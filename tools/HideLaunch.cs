using System;
using System.Runtime.InteropServices;
using System.Text;
using System.IO;
using System.Threading;
using Microsoft.Win32.SafeHandles;

// 프로그램을 "보이지 않는 별도 데스크톱"에서 실행하고, 끝날 때까지 기다린 뒤 종료 코드를 돌려준다.
// 그 데스크톱의 창(콘솔·Chrome 등)은 사용자 화면과 작업표시줄에 나타나지 않는다.
// 사용법: hidelaunch.exe <실행파일> [인자...]   (표준 입출력은 그대로 이어 준다)
static class HideLaunch
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO
    {
        public int cb; public string lpReserved, lpDesktop, lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
    [StructLayout(LayoutKind.Sequential)] struct COORD { public short X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr Attributes; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
        public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION Basic; public IO_COUNTERS Io;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktop(string name, IntPtr dev, IntPtr devmode, int flags, uint access, IntPtr sa);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
    [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint id);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
    [DllImport("kernel32.dll")] static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr sa, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int cls, IntPtr info, int len);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CreatePipe(out IntPtr read, out IntPtr write, IntPtr security, uint size);
    [DllImport("kernel32.dll")] static extern int CreatePseudoConsole(COORD size, IntPtr input, IntPtr output, uint flags, out IntPtr console);
    [DllImport("kernel32.dll")] static extern void ClosePseudoConsole(IntPtr console);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", EntryPoint = "CreateProcessW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessEx(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);

    sealed class PseudoConsole : IDisposable {
        IntPtr inputRead, inputWrite, outputRead, outputWrite, console;
        public IntPtr Attributes;
        Thread drain;
        public PseudoConsole() {
            try {
                if (!CreatePipe(out inputRead, out inputWrite, IntPtr.Zero, 0) || !CreatePipe(out outputRead, out outputWrite, IntPtr.Zero, 0)) throw new IOException("ConPTY pipes failed");
                if (CreatePseudoConsole(new COORD { X = 8192, Y = 25 }, inputRead, outputWrite, 0, out console) != 0) throw new IOException("ConPTY creation failed");
                var bytes = IntPtr.Zero;
                InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref bytes);
                Attributes = Marshal.AllocHGlobal(bytes);
                if (!InitializeProcThreadAttributeList(Attributes, 1, 0, ref bytes) || !UpdateProcThreadAttribute(Attributes, 0, new IntPtr(0x00020016), console, new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero)) throw new IOException("ConPTY attributes failed");
                drain = new Thread(() => {
                    try { using (var stream = new FileStream(new SafeFileHandle(outputRead, false), FileAccess.Read)) { var buffer = new byte[8192]; while (stream.Read(buffer, 0, buffer.Length) > 0) {} } } catch (IOException) {} catch (ObjectDisposedException) {}
                });
                drain.IsBackground = true; drain.Start();
            } catch { Dispose(); throw; }
        }
        public void Started() { Close(ref inputRead); Close(ref outputWrite); }
        static void Close(ref IntPtr handle) { if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; } }
        public void Dispose() {
            Close(ref inputRead); Close(ref outputWrite);
            if (console != IntPtr.Zero) { ClosePseudoConsole(console); console = IntPtr.Zero; }
            Close(ref inputWrite);
            if (drain != null) drain.Join(2000);
            Close(ref outputRead);
            if (Attributes != IntPtr.Zero) { DeleteProcThreadAttributeList(Attributes); Marshal.FreeHGlobal(Attributes); Attributes = IntPtr.Zero; }
        }
    }

    static int Main()
    {
        string[] args = Environment.GetCommandLineArgs();
        if (args.Length == 3 && args[1] == "--usage-server") {
            try { return UsageServer(args[2]); } catch (IOException) { return 0; } catch (Exception) { return 13; }
        }
        // 자기 자신(첫 토큰)을 뺀 나머지 명령줄을 그대로 사용
        string cl = Environment.CommandLine; int i = 0;
        if (cl.Length > 0 && cl[0] == '"') { i = cl.IndexOf('"', 1); i = i < 0 ? cl.Length : i + 1; }
        else { i = cl.IndexOf(' '); i = i < 0 ? cl.Length : i; }
        string rest = cl.Substring(i).TrimStart();
        if (rest.Length == 0) return 2;
        bool consoleless = rest.StartsWith("--consoleless ");
        if (consoleless) rest = rest.Substring("--consoleless ".Length).TrimStart();

        var si = new STARTUPINFO();
        si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
        try { return Run(rest, ref si, 0xFFFFFFFF, consoleless); } catch (Exception) { return 13; }
    }

    static int UsageServer(string exe)
    {
        string request;
        while ((request = Console.ReadLine()) != null) {
            if (request == "quit") break;
            if (request != "usage" && request != "legacy") { Console.WriteLine("2\t\t"); Console.Out.Flush(); continue; }
            string stdout = Path.GetTempFileName(), stderr = Path.GetTempFileName();
            int code = 4; string output = "", error = "";
            try {
                using (var outFile = new FileStream(stdout, FileMode.Create, FileAccess.Write, FileShare.ReadWrite))
                using (var errFile = new FileStream(stderr, FileMode.Create, FileAccess.Write, FileShare.ReadWrite)) {
                    var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
                    si.hStdOutput = outFile.SafeFileHandle.DangerousGetHandle();
                    si.hStdError = errFile.SafeFileHandle.DangerousGetHandle();
                    string command = "\"" + exe + "\" " + (request == "usage" ? "usage --json" : "-p /usage --print-timeout 25s");
                    code = Run(command, ref si, 45000, true);
                }
                output = File.ReadAllText(stdout, Encoding.UTF8); error = File.ReadAllText(stderr, Encoding.UTF8);
            } catch (Exception e) { error = e.Message; }
            finally { try { File.Delete(stdout); File.Delete(stderr); } catch {} }
            Console.WriteLine(code + "\t" + Convert.ToBase64String(Encoding.UTF8.GetBytes(output)) + "\t" + Convert.ToBase64String(Encoding.UTF8.GetBytes(error)));
            Console.Out.Flush();
        }
        return 0;
    }

    static int Run(string rest, ref STARTUPINFO si, uint timeout = 0xFFFFFFFF, bool consoleless = false)
    {
        string name = "aiud-" + Guid.NewGuid().ToString("N").Substring(0, 8);
        IntPtr d = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
        if (d == IntPtr.Zero) return 3;
        // 생성자 스레드까지 숨김 데스크톱에 둔다. 콘솔 호스트·하위 실행기의
        // 암묵적 창도 사용자가 입력 중인 데스크톱에 생성되지 않게 한다.
        IntPtr previous = GetThreadDesktop(GetCurrentThreadId());
        if (!SetThreadDesktop(d)) { CloseDesktop(d); return 5; }
        IntPtr job = IntPtr.Zero, info = IntPtr.Zero;
        PseudoConsole pty = null;
        var pi = new PROCESS_INFORMATION();
        try {
        si.lpDesktop = "winsta0\\" + name;
        si.dwFlags = 0x101; // STARTF_USESHOWWINDOW | STARTF_USESTDHANDLES
        si.wShowWindow = 0; // SW_HIDE
        if (si.hStdOutput == IntPtr.Zero) { si.hStdInput = GetStdHandle(-10); si.hStdOutput = GetStdHandle(-11); si.hStdError = GetStdHandle(-12); }
        foreach (var h in new[] { si.hStdInput, si.hStdOutput, si.hStdError }) if (h != IntPtr.Zero && h != new IntPtr(-1)) SetHandleInformation(h, 1, 1);

        // 이 프로그램이 죽으면 자식도 같이 종료되도록 Job 에 넣는다
        job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) return 6;
        var ext = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        ext.Basic.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE
        int len = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
        info = Marshal.AllocHGlobal(len); Marshal.StructureToPtr(ext, info, false);
        if (!SetInformationJobObject(job, 9, info, len)) return 6;

        var sb = new StringBuilder(rest);
        // CREATE_SUSPENDED | CREATE_NO_WINDOW
        if (consoleless) {
            pty = new PseudoConsole();
            var ex = new STARTUPINFOEX { StartupInfo = si, Attributes = pty.Attributes };
            ex.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
            if (!CreateProcessEx(null, sb, IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x00080000, IntPtr.Zero, null, ref ex, out pi)) return 4;
            pty.Started();
        } else if (!CreateProcess(null, sb, IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x08000000, IntPtr.Zero, null, ref si, out pi)) return 4;
        if (!AssignProcessToJobObject(job, pi.hProcess)) { TerminateProcess(pi.hProcess, 7); return 7; }
        if (ResumeThread(pi.hThread) == 0xFFFFFFFF) return 8;
        if (WaitForSingleObject(pi.hProcess, timeout) != 0) return 124;
        uint code; GetExitCodeProcess(pi.hProcess, out code);
        return (int)code;
        } finally {
            if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
            if (pi.hProcess != IntPtr.Zero) CloseHandle(pi.hProcess);
            if (job != IntPtr.Zero) CloseHandle(job);
            if (pty != null) pty.Dispose();
            if (info != IntPtr.Zero) Marshal.FreeHGlobal(info);
            SetThreadDesktop(previous);
            CloseDesktop(d);
        }
    }
}
