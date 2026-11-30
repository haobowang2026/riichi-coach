using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;

internal static class S42Host {
    private static async Task Pump(Stream source, Stream destination) {
        byte[] buffer = new byte[16384];
        int count;
        while ((count = await source.ReadAsync(buffer, 0, buffer.Length)) != 0) {
            await destination.WriteAsync(buffer, 0, count);
            await destination.FlushAsync();
        }
    }
    private static int Main() {
        try {
            string folder = AppDomain.CurrentDomain.BaseDirectory;
            string python = Path.GetFullPath(Path.Combine(folder, "..", "runtime", "python", "python.exe"));
            if (!File.Exists(python)) return 2;
            var start = new ProcessStartInfo(python, "-B -u \"" + Path.Combine(folder, "native_host.py") + "\"") {
                WorkingDirectory = folder, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
            };
            start.EnvironmentVariables["PYTHONUTF8"] = "1";
            using (var child = Process.Start(start)) {
                child.ErrorDataReceived += delegate {};
                child.BeginErrorReadLine();
                var input = Task.Run(async delegate {
                    try { await Pump(Console.OpenStandardInput(), child.StandardInput.BaseStream); }
                    finally { child.StandardInput.Close(); }
                });
                Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput()).GetAwaiter().GetResult();
                child.WaitForExit();
                GC.KeepAlive(input);
                return child.ExitCode;
            }
        } catch { return 1; }
    }
}
