using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

internal static class SelfCheck {
    const string Panel="Array.from(document.querySelectorAll('div')).find(e=>e.shadowRoot?.querySelector('.grip'))?.shadowRoot";
    static readonly string Version=typeof(SelfCheck).Assembly.GetName().Version.ToString(3);
    static async Task<string> WaitFor(CoreWebView2 core,string expr,string word,int milliseconds){
        var timer=Stopwatch.StartNew();string last="";
        do{
            string raw=await core.ExecuteScriptAsync(expr);
            if(raw!="null")last=App.Json.Deserialize<string>(raw)??"";
            if(last.Contains(word))return last;
            await Task.Delay(100);
        }while(timer.ElapsedMilliseconds<milliseconds);
        throw new TimeoutException("等待 "+word+" 超时。最后显示 "+last);
    }
    internal static async Task<object> Hall(CoreWebView2 core,CoreWebView2Environment env){
        core.Navigate(App.Hall);
        string ready=await WaitFor(core,Panel+"?.querySelector('strong')?.textContent","S42 教练 "+Version+"就绪",85000);
        await WaitFor(core,"(location.origin==='https://game.maj-soul.com' && document.querySelector('canvas') && !document.documentURI.startsWith('chrome-error:'))?'game canvas':''","game canvas",90000);
        return new {ok=true,webview=env.BrowserVersionString,origin=new Uri(core.Source).GetLeftPart(UriPartial.Authority),
            title=core.DocumentTitle,canvas=true,localEngine=ready};
    }
    internal static async Task<object> Run(CoreWebView2 core,CoreWebView2Environment env){
        const string site="coach-test.mahjongsoul.com";
        core.SetVirtualHostNameToFolderMapping(site,Path.Combine(App.Folder,"qa"),CoreWebView2HostResourceAccessKind.DenyCors);
        core.AddWebResourceRequestedFilter("https://*/*",CoreWebView2WebResourceContext.All);
        core.WebResourceRequested+=(s,e)=>{
            Uri u;if(Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out u) && u.Scheme=="https" && u.Host!=site)
                e.Response=env.CreateWebResourceResponse(null,403,"Offline self-test","");
        };
        core.Navigate("https://"+site+"/fixture.html");
        string ready=await WaitFor(core,Panel+"?.querySelector('strong')?.textContent","S42 教练 "+Version+"就绪",45000);
        await core.ExecuteScriptAsync("window.coachTest.offer()");
        string tip=await WaitFor(core,Panel+"?.querySelector('strong')?.textContent","建议打",7000);
        string source=await WaitFor(core,Panel+"?.querySelector('small')?.textContent","本机 S42",6500);
        await core.ExecuteScriptAsync("window.coachTest.checkLayout()");
        await WaitFor(core,"document.body.dataset.layoutCheck","ok",4000);
        await core.ExecuteScriptAsync("window.coachTest.offer(400,0)");
        await WaitFor(core,Panel+"?.querySelector('.turn-clock')?.textContent","计时估算已到",4500);
        string held=await WaitFor(core,Panel+"?.querySelector('strong')?.textContent",tip,2000);
        if(held!=tip || await core.ExecuteScriptAsync(Panel+"?.querySelector('.cue')?.dataset.state")!="\"final\"")
            throw new IOException("计时走完后定牌发生变化。");
        await core.ExecuteScriptAsync("window.coachTest.finish()");
        string archive=null;var timer=Stopwatch.StartNew();
        while(timer.ElapsedMilliseconds<12000 && archive==null){
            foreach(string file in Directory.GetFiles(App.Downloads,"*.json",SearchOption.AllDirectories)){
                if(File.ReadAllText(file).Contains("riichi-coach-game-v1")){archive=file;break;}
            }
            if(archive==null)await Task.Delay(150);
        }
        if(archive==null)throw new IOException("赛后牌谱没有写入测试下载目录。");
        string report=Path.Combine(App.Data,"self-test.html");await App.MakeReport(archive,report,"auto");
        if(!File.ReadAllText(report).Contains("当时显示的提示"))throw new IOException("复盘报告生成失败。");
        await core.ExecuteScriptAsync("void window.coachTest.activities()");
        await WaitFor(core,"document.body?.dataset.activities","18/18",30000);
        core.Navigate(App.Settings);
        await WaitFor(core,"document.querySelector('#status')?.textContent","当前使用本机教练",12000);
        await core.ExecuteScriptAsync("chrome.runtime.sendMessage({kind:'plan-settings',action:'status'}).then(s=>document.body.dataset.coachTest=(!s?.error && s?.enabled===false && s?.sharing!==true && !s?.account)?'own-sign-in-required':'unexpected-state');void 0");
        await WaitFor(core,"document.body?.dataset.coachTest","own-sign-in-required",8500);
        return new {ok=true,version=Version,webview=env.BrowserVersionString,extension=App.ExtensionId,
            localEngine=ready,action=tip,source=source,panelLayout=true,archiveWritten=true,reviewHtml=true,eventRooms=18,cloud="fresh user signed out"};
    }
}
