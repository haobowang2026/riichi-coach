using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Bootstrap {
    static string Digest(Stream s){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(s)).Replace("-","").ToLowerInvariant();}
    static bool Ready(string dir){
        string marker=Path.Combine(dir,".complete");
        return File.Exists(marker)&&File.ReadAllText(marker)==BuildInfo.Hash &&
            File.Exists(Path.Combine(dir,"RiichiCoach.exe"))&&File.Exists(Path.Combine(dir,"extension","worker.js"))&&
            File.Exists(Path.Combine(dir,"s42","model.onnx"))&&File.Exists(Path.Combine(dir,"runtime","node","node.exe"));
    }
    static string Install(string root){
        string versions=Path.Combine(root,"versions");
        Directory.CreateDirectory(versions);
        string stem=Path.Combine(versions,BuildInfo.Version+"-"+BuildInfo.Hash.Substring(0,12)),dest=stem;
        for(int n=0;Directory.Exists(dest);n++){
            if(Ready(dest))return dest;
            dest=stem+"-repair-"+(n+1);
        }
        // The install mutex owns this new immutable directory. Mark it
        // complete last, so interruption never activates a partial version.
        // On Windows a virus scanner may hold open newly unpacked DLLs and
        // prevent renaming an otherwise complete directory.
        Directory.CreateDirectory(dest);
        string safe=Path.GetFullPath(dest)+Path.DirectorySeparatorChar;
        bool complete=false;
        try{
            using(Stream payload=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")){
                if(payload==null||Digest(payload)!=BuildInfo.Hash)throw new InvalidDataException("安装文件校验失败，请从发布页重新下载。");
                payload.Position=0;
                using(var zip=new ZipArchive(payload,ZipArchiveMode.Read)){
                    foreach(var entry in zip.Entries){
                        string path=Path.GetFullPath(Path.Combine(dest,entry.FullName));
                        if(!path.StartsWith(safe,StringComparison.OrdinalIgnoreCase)||Path.IsPathRooted(entry.FullName))
                            throw new InvalidDataException("安装包包含无效路径。");
                        if(entry.FullName.EndsWith("/")){Directory.CreateDirectory(path);continue;}
                        Directory.CreateDirectory(Path.GetDirectoryName(path));
                        using(var source=entry.Open())using(var target=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))source.CopyTo(target);
                    }
                }
            }
            File.WriteAllText(Path.Combine(dest,".complete"),BuildInfo.Hash,new UTF8Encoding(false));
            complete=true;return dest;
        }finally{
            if(!complete && Directory.Exists(dest)&&String.Equals(Path.GetDirectoryName(Path.GetFullPath(dest)),Path.GetFullPath(versions),StringComparison.OrdinalIgnoreCase))
                try{Directory.Delete(dest,true);}catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    [STAThread] static int Main(string[] args){
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
        bool test=args.Length==2&&(args[0]=="--self-test"||args[0]=="--verify-hall");
        if(args.Length!=0&&!test)return 2;
        try{
            if(!Environment.Is64BitOperatingSystem)throw new PlatformNotSupportedException("此发行包需要 64 位 Windows。");
            string root=test?Path.Combine(Path.GetTempPath(),"RCS-"+Guid.NewGuid().ToString("N").Substring(0,16)):
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"RiichiCoachDesktop");
            string dir;
            using(var gate=new Mutex(false,"Local\\RiichiCoach.Unpack."+System.Security.Principal.WindowsIdentity.GetCurrent().User.Value)){
                bool held;try{held=gate.WaitOne(120000);}catch(AbandonedMutexException){held=true;}
                if(!held)throw new TimeoutException("另一个安装进程正在释放文件。");
                try{dir=Install(root);}finally{gate.ReleaseMutex();}
            }
            var launch=new ProcessStartInfo(Path.Combine(dir,"RiichiCoach.exe")){WorkingDirectory=dir,UseShellExecute=false};
            if(test){
                launch.Arguments=args[0]+" \""+Path.GetFullPath(args[1])+"\"";
                launch.EnvironmentVariables.Remove("PYTHONHOME");launch.EnvironmentVariables.Remove("PYTHONPATH");
                launch.EnvironmentVariables.Remove("NODE_PATH");launch.EnvironmentVariables.Remove("NODE_OPTIONS");
                launch.EnvironmentVariables["PATH"]=Environment.SystemDirectory+";"+Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            }
            using(var p=Process.Start(launch)){
                if(!test)return 0;
                p.WaitForExit();int code=p.ExitCode;
                string parent=Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar);
                if(code==0 && String.Equals(Path.GetDirectoryName(Path.GetFullPath(root)),parent,StringComparison.OrdinalIgnoreCase) &&
                    Path.GetFileName(root).StartsWith("RCS-",StringComparison.Ordinal)){
                    for(int i=0;i<5;i++)try{Directory.Delete(root,true);break;}catch(IOException){Thread.Sleep(300);}catch(UnauthorizedAccessException){Thread.Sleep(300);}
                }
                return code;
            }
        }catch(Exception e){
            if(test)File.WriteAllText(args[1],e.ToString());else MessageBox.Show(e.Message,"雀魂手牌教练",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
