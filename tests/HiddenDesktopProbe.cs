using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

class HiddenDesktopProbe {
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll")] static extern bool AllocConsole();
    [DllImport("kernel32.dll")] static extern bool FreeConsole();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool GetUserObjectInformation(IntPtr h, int index, StringBuilder value, int size, out int needed);
    static void Main(string[] args) {
        var name = new StringBuilder(256); int needed;
        if (!GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, name, 512, out needed)) Environment.Exit(1);
        bool allocated = args.Length > 0 && args[0] == "allocation-check" && AllocConsole();
        Console.WriteLine("{\"desktop\":\"" + name + "\",\"console\":" + GetConsoleWindow().ToInt64() + ",\"visible\":" + (IsWindowVisible(GetConsoleWindow()) ? "true" : "false") + ",\"updaterDisabled\":" + (Environment.GetEnvironmentVariable("AGY_CLI_DISABLE_AUTO_UPDATE") == "true" ? "true" : "false") + ",\"allocated\":" + (allocated ? "true" : "false") + "}");
        if (allocated) FreeConsole();
        if (args.Length == 0) {
            // A CLI can start another console application without explicitly hiding it.
            // It must still inherit the private desktop, never the user's input desktop.
            var info = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "child");
            info.UseShellExecute = false; info.RedirectStandardOutput = true;
            using (var child = Process.Start(info)) { Console.Write(child.StandardOutput.ReadToEnd()); child.WaitForExit(); Environment.Exit(child.ExitCode); }
        }
    }
}
