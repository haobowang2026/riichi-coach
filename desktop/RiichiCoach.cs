using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class App {
    internal const string ExtensionId = "nokapfhgdijhcpbinnelhfhkcloomllf";
    internal const string Hall = "https://game.maj-soul.com/1/";
    internal const string Settings = "chrome-extension://" + ExtensionId + "/plan.html";
    internal static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory;
    internal static readonly string Data = Path.GetFullPath(Path.Combine(Folder, "..", "..", "data"));
    internal static readonly string Downloads = Path.Combine(Data, "downloads");
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    internal static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
    internal static void Open(string path) { Process.Start(new ProcessStartInfo(path) { UseShellExecute = true }); }
    internal static string Arg(string value) { return "\"" + value + "\""; }
    internal static async Task MakeReport(string file,string dest,string seat){
        string exe=Path.Combine(Folder,"runtime","python","python.exe");
        var info=new ProcessStartInfo(exe,"-B -X utf8 "+Arg(Path.Combine(Folder,"s42","report_file.py"))+" "+Arg(file)+" "+Arg(dest)+" "+seat){
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true,StandardErrorEncoding=Encoding.UTF8};
        using(var process=Process.Start(info)){
            string error=await process.StandardError.ReadToEndAsync();await Task.Run(()=>process.WaitForExit());
            if(process.ExitCode!=0)throw new InvalidDataException(error.Trim());
        }
    }
    [STAThread] private static int Main(string[] args) {
        bool test = args.Length == 2 && (args[0] == "--self-test" || args[0] == "--verify-hall");
        if (args.Length != 0 && !test) return 2;
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string sid = System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
        using (var gate = new Mutex(false,"Local\\RiichiCoach.Desktop." + sid))
        using (var show = new EventWaitHandle(false,EventResetMode.AutoReset,"Local\\RiichiCoach.Show." + sid)) {
            bool acquired;
            try { acquired = gate.WaitOne(0); } catch (AbandonedMutexException) { acquired = true; }
            if (!acquired) { if (!test) show.Set(); return test ? 3 : 0; }
            try {
                Directory.CreateDirectory(Downloads);
                using (var form = new CoachWindow(test ? args[1] : null,test && args[0]=="--verify-hall")) {
                    var waiter = ThreadPool.RegisterWaitForSingleObject(show,(o,t)=>{
                        if (form.IsHandleCreated && !form.IsDisposed) try {
                            form.BeginInvoke(new Action(()=>{ form.WindowState=FormWindowState.Normal; form.Activate(); }));
                        } catch (InvalidOperationException) {}
                    },null,Timeout.Infinite,false);
                    try { Application.Run(form); return form.ExitCode; } finally { waiter.Unregister(null); }
                }
            } catch (Exception e) {
                if (test) File.WriteAllText(args[1],Json.Serialize(new { ok=false,error=e.Message }),Utf8);
                else MessageBox.Show(e.Message,"雀魂手牌教练",MessageBoxButtons.OK,MessageBoxIcon.Error);
                return 1;
            } finally { gate.ReleaseMutex(); }
        }
    }
}

// WebView2 uses the Edge NativeMessagingHosts registry path. Each lease
// belongs to this Windows user and authorizes only the app's extension.
internal sealed class HostLease : IDisposable {
    readonly string registryPath, manifest;
    readonly object previous;
    readonly bool existed;
    internal HostLease(string suffix,string directory,string executable) {
        string name = "org.riichicoach.desktop." + suffix;
        registryPath = @"Software\Microsoft\Edge\NativeMessagingHosts\" + name;
        manifest = Path.Combine(App.Folder,directory,"native-host.json");
        string host = Path.Combine(App.Folder,directory,executable);
        if (!File.Exists(host)) throw new FileNotFoundException("缺少本机组件",host);
        var config = new Dictionary<string,object>{
            {"name",name},{"description","Riichi Coach desktop"},{"type","stdio"},{"path",host},
            {"allowed_origins",new[]{"chrome-extension://" + App.ExtensionId + "/"}}};
        File.WriteAllText(manifest,App.Json.Serialize(config),App.Utf8);
        using(var existing=Registry.CurrentUser.OpenSubKey(registryPath)) { existed=existing!=null; }
        using(var key=Registry.CurrentUser.CreateSubKey(registryPath)) {
            previous=key.GetValue(""); key.SetValue("",manifest,RegistryValueKind.String);
        }
    }
    public void Dispose(){
        bool remove=false;
        using(var key=Registry.CurrentUser.OpenSubKey(registryPath,true)){
            if(key==null || !String.Equals(key.GetValue("") as string,manifest,StringComparison.OrdinalIgnoreCase))return;
            if(previous!=null)key.SetValue("",previous);
            else {key.DeleteValue("",false);remove=!existed && key.ValueCount==0 && key.SubKeyCount==0;}
        }
        if(remove) Registry.CurrentUser.DeleteSubKey(registryPath,false);
    }
}

internal sealed class CoachWindow : Form {
    readonly WebView2 game = new WebView2 { Dock=DockStyle.Fill };
    readonly ToolStrip bar = new ToolStrip { GripStyle=ToolStripGripStyle.Hidden, Dock=DockStyle.Top, Padding=new Padding(5,3,5,3) };
    readonly ToolStripButton models=new ToolStripButton("模型设置"), review=new ToolStripButton("赛后复盘"), files=new ToolStripButton("牌谱文件夹");
    readonly List<HostLease> leases=new List<HostLease>();
    readonly string testResult;
    readonly bool verifyHall;
    static readonly string[] halls={App.Hall,"https://game.mahjongsoul.com/","https://mahjongsoul.game.yo-star.com/"};
    readonly string hallPreference=Path.Combine(App.Data,"hall.txt");
    CoreWebView2Environment environment;
    Form settingsWindow;
    internal int ExitCode { get; private set; }
    internal CoachWindow(string result,bool liveTest) {
        testResult=result;verifyHall=liveTest; Text="雀魂手牌教练"; Width=1310; Height=805;
        MinimumSize=new Size(640,440); StartPosition=FormStartPosition.CenterScreen;
        if(result!=null){ShowInTaskbar=false;Opacity=0;}
        var regions=new ToolStripDropDownButton("大厅");
        string[] labels={"中文","日本語","English"};
        for(int i=0;i<halls.Length;i++){
            string url=halls[i];
            regions.DropDownItems.Add(labels[i],null,(s,e)=>{File.WriteAllText(hallPreference,url,App.Utf8);game.CoreWebView2.Navigate(url);});
        }
        bar.Items.AddRange(new ToolStripItem[]{regions,models,review,files});bar.Enabled=false;
        Controls.Add(game);Controls.Add(bar);
        models.Click+=async(s,e)=>await OpenSettings();
        files.Click+=(s,e)=>{string p=Path.Combine(App.Downloads,"雀魂赛后复盘");Directory.CreateDirectory(p);App.Open(p);};
        review.Click+=async(s,e)=>await Review();
        Shown+=async(s,e)=>await Start();
    }
    async Task Start(){
        try{
            bool missingRuntime=false;
            try{CoreWebView2Environment.GetAvailableBrowserVersionString();}
            catch(WebView2RuntimeNotFoundException){missingRuntime=true;}
            if(missingRuntime){
                if(testResult!=null || MessageBox.Show(this,"这台电脑需要 Microsoft Edge WebView2。现在运行随包提供的微软在线安装程序吗？",
                    Text,MessageBoxButtons.YesNo,MessageBoxIcon.Information)!=DialogResult.Yes)
                    throw new InvalidOperationException("需要 Microsoft Edge WebView2 运行时才能打开游戏窗口。");
                string installer=Path.Combine(App.Folder,"runtime","MicrosoftEdgeWebView2Setup.exe");
                using(var p=Process.Start(new ProcessStartInfo(installer,"/install") {UseShellExecute=true})){
                    await Task.Run(()=>p.WaitForExit());
                }
                CoreWebView2Environment.GetAvailableBrowserVersionString();
            }
            leases.Add(new HostLease("plan","cloud","ChatGPTCoach.exe"));
            leases.Add(new HostLease("s42","s42","S42Host.exe"));
            var options=new CoreWebView2EnvironmentOptions {AreBrowserExtensionsEnabled=true};
            environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(App.Data,"webview"),options);
            await game.EnsureCoreWebView2Async(environment);
            var core=game.CoreWebView2;
            var extension=await core.Profile.AddBrowserExtensionAsync(Path.Combine(App.Folder,"extension"));
            if(extension.Id!=App.ExtensionId)throw new InvalidDataException("扩展标识与发行包不匹配。");
            core.Profile.DefaultDownloadFolderPath=App.Downloads;
            Configure(core);
            core.WebMessageReceived+=async(s,m)=>{
                Uri src;
                if(!Uri.TryCreate(m.Source,UriKind.Absolute,out src)||src.Scheme!="https")return;
                string message;
                try{message=m.TryGetWebMessageAsString();}catch(ArgumentException){return;}
                if(message=="riichi-coach:settings" && GameSite(src))await OpenSettings();
            };
            bar.Enabled=true;
            if(testResult==null){
                string saved=File.Exists(hallPreference)?File.ReadAllText(hallPreference):App.Hall;
                core.Navigate(Array.IndexOf(halls,saved)>=0?saved:App.Hall);return;
            }
            var result=verifyHall?await SelfCheck.Hall(core,environment):await SelfCheck.Run(core,environment);
            File.WriteAllText(testResult,App.Json.Serialize(result),App.Utf8);
            Close();
        }catch(Exception ex){
            ExitCode=1;
            if(testResult!=null)File.WriteAllText(testResult,App.Json.Serialize(new{ok=false,error=ex.ToString()}),App.Utf8);
            else MessageBox.Show(this,"启动失败。"+ex.Message,Text,MessageBoxButtons.OK,MessageBoxIcon.Error);
            Close();
        }
    }
    static bool GameSite(Uri u){
        var hosts=new[]{"maj-soul.com","majsoul.com","maj-soul.net","mahjongsoul.com","mahjongsoul.yo-star.com","mahjongsoul.game.yo-star.com"};
        foreach(string h in hosts)if(u.Host.Equals(h,StringComparison.OrdinalIgnoreCase)||u.Host.EndsWith("."+h,StringComparison.OrdinalIgnoreCase))return true;
        return false;
    }
    void Configure(CoreWebView2 core){
        core.NewWindowRequested+=async(sender,e)=>{
            var deferral=e.GetDeferral();e.Handled=true;
            try{
                Uri uri;
                if(!String.IsNullOrEmpty(e.Uri) && Uri.TryCreate(e.Uri,UriKind.Absolute,out uri) &&
                   uri.Scheme!="http" && uri.Scheme!="https" && uri.Scheme!="about" && uri.Scheme!="chrome-extension")return;
                if(e.Uri==App.Settings){await OpenSettings();return;}
                var form=new Form{Text="雀魂手牌教练",Width=950,Height=700,StartPosition=FormStartPosition.CenterParent};
                var web=new WebView2{Dock=DockStyle.Fill};form.Controls.Add(web);form.Show(this);
                try{await web.EnsureCoreWebView2Async(environment);Configure(web.CoreWebView2);e.NewWindow=web.CoreWebView2;}
                catch{form.Dispose();throw;}
            }catch(Exception ex){if(testResult==null)MessageBox.Show(this,ex.Message,Text);}
            finally{deferral.Complete();}
        };
        core.WindowCloseRequested+=(s,e)=>{var parent=FindFormFor(core);if(parent!=null)parent.Close();};
    }
    Form FindFormFor(CoreWebView2 core){
        foreach(Form f in OwnedForms)foreach(Control c in f.Controls){var web=c as WebView2;if(web!=null&&web.CoreWebView2==core)return f;}
        return null;
    }
    async Task OpenSettings(){
        if(environment==null)return;
        if(settingsWindow!=null&&!settingsWindow.IsDisposed){settingsWindow.Activate();return;}
        var form=new Form {Text="模型设置",Width=720,Height=620,StartPosition=FormStartPosition.CenterParent};
        settingsWindow=form;
        try{
            var web=new WebView2{Dock=DockStyle.Fill};form.Controls.Add(web);form.Show(this);
            await web.EnsureCoreWebView2Async(environment);Configure(web.CoreWebView2);
            web.CoreWebView2.Navigate(App.Settings);
        }catch(Exception e){form.Dispose();MessageBox.Show(this,e.Message,Text);}
    }
    async Task Review(){
        string folder=Path.Combine(App.Downloads,"雀魂赛后复盘");Directory.CreateDirectory(folder);
        using(var dlg=new OpenFileDialog{Title="选择已结算的牌谱",InitialDirectory=folder,Filter="雀魂牌谱或 MJAI|*.json;*.jsonl"}){
            if(dlg.ShowDialog(this)!=DialogResult.OK)return;
            string file=dlg.FileName,seat="auto";Guid ident;
            if(!Guid.TryParse(Path.GetFileNameWithoutExtension(file),out ident)){
                using(var chooser=new Form{Text="完整牌谱的起始座位",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(285,78),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
                    var list=new ComboBox{Left=10,Top=12,Width=145,DropDownStyle=ComboBoxStyle.DropDownList};
                    list.Items.AddRange(new object[]{"东（庄）","南","西","北"});list.SelectedIndex=0;
                    var ok=new Button{Left=170,Top=11,Text="打开复盘",DialogResult=DialogResult.OK,AutoSize=true};
                    chooser.Controls.AddRange(new Control[]{list,ok});chooser.AcceptButton=ok;
                    if(chooser.ShowDialog(this)!=DialogResult.OK)return;seat=list.SelectedIndex.ToString();
                }
            }
            review.Enabled=false;
            try{
                string reports=Path.Combine(App.Data,"review");Directory.CreateDirectory(reports);
                string dest=Path.Combine(reports,Path.GetFileNameWithoutExtension(file)+".html");
                await App.MakeReport(file,dest,seat);
                App.Open(dest);
            }catch(Exception e){MessageBox.Show(this,e.Message,"复盘未完成",MessageBoxButtons.OK,MessageBoxIcon.Information);}
            finally{review.Enabled=true;}
        }
    }
    protected override void OnFormClosed(FormClosedEventArgs e){
        foreach(Form f in OwnedForms)f.Dispose();game.Dispose();
        for(int i=leases.Count-1;i>=0;i--)leases[i].Dispose();base.OnFormClosed(e);
    }
}
