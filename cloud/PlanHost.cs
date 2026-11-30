using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Threading.Tasks;

internal static class PlanHost {
    private static async Task Pump(Stream source, Stream dest) {
        byte[] buffer = new byte[16384]; int n;
        while ((n = await source.ReadAsync(buffer, 0, buffer.Length)) != 0) {
            await dest.WriteAsync(buffer, 0, n); await dest.FlushAsync();
        }
    }
    private static int Main(string[] args) {
        try {
            if (args.Length == 1 && (args[0] == "--protect" || args[0] == "--unprotect")) {
                using (var data = new MemoryStream()) {
                    Console.OpenStandardInput().CopyTo(data);
                    byte[] input = data.ToArray();
                    byte[] output = args[0] == "--protect" ? ProtectedData.Protect(input, null, DataProtectionScope.CurrentUser)
                        : ProtectedData.Unprotect(input, null, DataProtectionScope.CurrentUser);
                    using (var stdout = Console.OpenStandardOutput()) { stdout.Write(output,0,output.Length); stdout.Flush(); }
                    Array.Clear(input,0,input.Length); Array.Clear(output,0,output.Length);
                }
                return 0;
            }
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string node = Path.GetFullPath(Path.Combine(baseDir, "..", "runtime", "node", "node.exe"));
            if (!File.Exists(node)) return 2;
            string flag = args.Length == 1 && args[0] == "--connect" ? " --connect" : "";
            var start = new ProcessStartInfo(node, "\"" + Path.Combine(baseDir, "plan-host.cjs") + "\"" + flag) {
                WorkingDirectory = baseDir, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
            };
            start.EnvironmentVariables["NODE_USE_ENV_PROXY"] = "1";
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            start.EnvironmentVariables.Remove("NODE_PATH");
            using (var child = Process.Start(start)) {
                child.ErrorDataReceived += delegate {}; child.BeginErrorReadLine();
                var inputPump = Task.Run(async delegate {
                    try { await Pump(Console.OpenStandardInput(),child.StandardInput.BaseStream); }
                    finally { child.StandardInput.Close(); }
                });
                Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput()).GetAwaiter().GetResult();
                child.WaitForExit(); GC.KeepAlive(inputPump); return child.ExitCode;
            }
        } catch { return 1; }
    }
}
