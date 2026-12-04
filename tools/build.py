"""Build the standalone Windows x64 executable using the Windows .NET Framework compiler."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import Request, urlopen
import zipfile

ROOT=Path(__file__).resolve().parents[1]
LOCK=json.loads((ROOT/'tools/dependencies.json').read_text('utf8'))
VERSION=json.loads((ROOT/'extension/manifest.json').read_text('utf8'))['version']
MODEL_SHA='30381bf21389e2d25d3edf48fed11bf772336ef3daeee67d1bdae7fb9dd30cb4'
ENCODER_SHA='09f986fb61f153a7e791068fe340540efa62a2d6558d49a4e1e0a8fa2cddcf94'
EXTENSION_FILES=('manifest.json','archive-bridge.js','archive-store.js','ahead.js','coach-panel.js','draw-forecast.js','event-rules.js','event-turns.js','feed.js',
    'hand-coach.js','panel.js','plan-settings.js','plan.html','plan.js','reasoning.js','s42.js','s42-policy.js','scoring.js','shanten.js','table-guide.js','turn-review.js',
    'trained.js','upgrade.html','upgrade.js','value-routes.js','worker.js','LICENSE')


def digest(path):
    with path.open('rb') as src: return file_digest(src,'sha256').hexdigest()


def acquire(item,cache):
    name,info=item; dest=cache/name
    if dest.exists() and digest(dest)==info['sha256']:return dest
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(dir=cache,delete=False) as out:
            tmp=Path(out.name)
            with urlopen(Request(info['url'],headers={'User-Agent':'RiichiCoach-build'}),timeout=90) as resp:
                shutil.copyfileobj(resp,out)
        if digest(tmp)!=info['sha256']:raise ValueError('Checksum mismatch: '+name)
        tmp.replace(dest)
    finally:
        if tmp:tmp.unlink(missing_ok=True)
    return dest


def copy_file(src,dest):
    dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dest)


def write_stream(stream,dest):
    dest.parent.mkdir(parents=True,exist_ok=True)
    with stream as src,dest.open('wb') as out:shutil.copyfileobj(src,out)


def member_path(base,name):
    p=PurePosixPath(name)
    if p.is_absolute() or '..' in p.parts or any(':' in n or '\\' in n for n in p.parts):
        raise ValueError('Invalid archive member')
    return base.joinpath(*p.parts)


def python_runtime(archive,folder):
    with tarfile.open(archive) as tf:
        for entry in tf:
            if not entry.isfile():continue
            p=PurePosixPath(entry.name)
            if p.parts[0]!='python' or len(p.parts)<2:continue
            rel=PurePosixPath(*p.parts[1:])
            if rel.parts[0]=='Lib':
                if any(n in {'site-packages','__pycache__','test','tests','ensurepip','idlelib','tkinter','turtledemo'} for n in rel.parts):continue
                if rel.suffix not in {'.py','.txt','.pem','.pickle','.cfg'}:continue
            elif rel.parts[0]!='DLLs' and str(rel) not in {'python.exe','python3.dll','python312.dll','vcruntime140.dll','vcruntime140_1.dll','LICENSE.txt'}:
                continue
            write_stream(tf.extractfile(entry),member_path(folder,str(rel)))
    (folder/'python312._pth').write_text('python312.zip\n.\nLib\nDLLs\nLib/site-packages\n../../s42\n',encoding='ascii')


def pack_wheels(files,python):
    site=python/'Lib/site-packages'
    for f in files:
        if f.suffix!='.whl':continue
        with zipfile.ZipFile(f) as z:
            for name in z.namelist():
                p=PurePosixPath(name)
                if name.endswith('/') or '__pycache__' in p.parts or p.suffix in {'.pyc','.pdb'}:continue
                if p.parts[0]=='onnxruntime' and len(p.parts)>1 and p.parts[1] in {'tools','transformers','quantization','datasets','backend'}:continue
                if p.parts[0]=='numpy' and any(part in {'tests','include'} for part in p.parts):continue
                if f.name.startswith('msvc_runtime-'):
                    if len(p.parts)==3 and p.parts[1]=='data' and p.name in {'msvcp140.dll','msvcp140_1.dll'}:
                        write_stream(z.open(name),python/p.name)
                    elif '.dist-info/' in name:write_stream(z.open(name),member_path(site,name))
                    continue
                write_stream(z.open(name),member_path(site,name))


def compiler(out,sources,refs,resource=None):
    csc=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    command=[str(csc),'/nologo','/optimize+','/target:winexe','/platform:x64','/codepage:65001',
        '/win32manifest:'+str(ROOT/'desktop/app.manifest'),'/out:'+str(out)]
    command+=['/reference:'+str(r) for r in refs]
    if resource:command.append('/resource:'+str(resource)+',payload.zip')
    subprocess.run(command+[str(s) for s in sources],check=True)


def build(cache,out,custom_encoder):
    cache.mkdir(parents=True,exist_ok=True);out.mkdir(parents=True,exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:files=list(pool.map(lambda e:acquire(e,cache),LOCK.items()))
    def find(prefix):return next(f for f in files if f.name.startswith(prefix))
    model=ROOT/'s42/model.onnx';encoder=custom_encoder or ROOT/'s42/libriichi.pyd'
    if digest(model)!=MODEL_SHA or (not custom_encoder and digest(encoder)!=ENCODER_SHA):raise ValueError('Model or encoder hash mismatch')
    with tempfile.TemporaryDirectory(prefix='riichi-build-',dir=cache) as temp:
        work=Path(temp);stage=work/'app';stage.mkdir()
        for name in EXTENSION_FILES:copy_file(ROOT/'extension'/name,stage/'extension'/name)
        for name in ['plan-host.cjs','plan-service.cjs','vendor/LICENSE','vendor/SOURCE.txt','vendor/THIRD_PARTY_NOTICES.md','vendor/siwc-local.cjs']:
            copy_file(ROOT/'cloud'/name,stage/'cloud'/name)
        for name in ['native_host.py','record.py','review.py','review_inbox.py','visible_state.py','report_file.py','LICENSE','LICENSE.AGPL','NOTICE']:
            copy_file(ROOT/'s42'/name,stage/'s42'/name)
        copy_file(model,stage/'s42/model.onnx');copy_file(encoder,stage/'s42/libriichi.pyd')
        for name in ['fixture.html','fixture.js']:copy_file(ROOT/'tests'/name,stage/'qa'/name)
        for name in ['README.md','THIRD_PARTY.md']:copy_file(ROOT/name,stage/name)
        copy_file(ROOT/'docs/activity-modes.md',stage/'docs/activity-modes.md')
        copy_file(ROOT/'docs/panel-preview.png',stage/'docs/panel-preview.png')
        copy_file(ROOT/'docs/reasoning-settings.png',stage/'docs/reasoning-settings.png')
        for f in (ROOT/'licenses').iterdir():
            if f.is_file():copy_file(f,stage/'licenses'/f.name)
        copy_file(ROOT/'third_party/Mortal-0cff2b5.tar.gz',stage/'licenses/Mortal-0cff2b5.tar.gz')
        copy_file(ROOT/'tools/build-encoder.ps1',stage/'licenses/build-encoder.ps1')
        python=stage/'runtime/python';python_runtime(find('cpython-'),python);pack_wheels(files,python)
        with zipfile.ZipFile(find('node-v')) as z:
            for item in ['LICENSE','node.exe']:
                write_stream(z.open('node-v24.22.3-win-x64/'+item),stage/'runtime/node'/item)
        with zipfile.ZipFile(find('microsoft.web.webview2')) as z:
            for item in ['Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll']:
                write_stream(z.open('lib/net462/'+item),stage/item)
            write_stream(z.open('runtimes/win-x64/native/WebView2Loader.dll'),stage/'WebView2Loader.dll')
            for name in ['LICENSE.txt','NOTICE.txt']:write_stream(z.open(name),stage/'licenses'/('WebView2-'+name))
        copy_file(find('MicrosoftEdgeWebView2Setup'),stage/'runtime/MicrosoftEdgeWebView2Setup.exe')
        metadata=work/'Version.cs'
        metadata.write_text('using System.Reflection;\n[assembly: AssemblyVersion("'+VERSION+'.0")]\n[assembly: AssemblyProduct("Riichi Coach")]\n',encoding='utf8')
        compiler(stage/'cloud/ChatGPTCoach.exe',[ROOT/'cloud/PlanHost.cs',metadata],['System.Security.dll'])
        compiler(stage/'s42/S42Host.exe',[ROOT/'s42/S42Host.cs',metadata],[])
        compiler(stage/'RiichiCoach.exe',[ROOT/'desktop/RiichiCoach.cs',ROOT/'desktop/SelfCheck.cs',metadata],
            ['System.Drawing.dll','System.Windows.Forms.dll','System.Web.Extensions.dll',stage/'Microsoft.Web.WebView2.Core.dll',stage/'Microsoft.Web.WebView2.WinForms.dll'])
        payload=work/'payload.zip'
        with zipfile.ZipFile(payload,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
            for f in sorted(stage.rglob('*')):
                if f.is_file():z.write(f,f.relative_to(stage).as_posix())
        info=work/'BuildInfo.cs';info.write_text('internal static class BuildInfo { internal const string Hash="'+digest(payload)+'", Version="'+VERSION+'"; }',encoding='ascii')
        name='RiichiCoach-'+VERSION+'-win-x64.exe'
        compiler(work/name,[ROOT/'desktop/Bootstrap.cs',info,metadata],['System.Windows.Forms.dll','System.IO.Compression.dll'],payload)
        copy_file(work/name,out/name)
        (out/'SHA256SUMS.txt').write_text(digest(out/name)+'  '+name+'\n',encoding='ascii')
        print(name,(out/name).stat().st_size,digest(out/name),flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--cache',type=Path,default=ROOT/'.cache')
    parser.add_argument('--out',type=Path,default=ROOT/'dist')
    parser.add_argument('--encoder',type=Path,help='use a locally rebuilt observation encoder')
    args=parser.parse_args();build(args.cache.resolve(),args.out.resolve(),args.encoder)
