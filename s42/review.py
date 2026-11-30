"""Local completed-game review. Run with FILE [--seat 0..3] [--out FILE]."""
from pathlib import Path
import argparse, collections, hashlib, html, json, re, shutil, statistics, subprocess, sys, time
from datetime import datetime, timezone, timedelta
ROOT=Path(__file__).resolve().parent
import numpy as np
import onnxruntime as ort
import libriichi
from record import convert

def read_replay(path):
    b=path.read_bytes()
    if path.suffix=='.zst':
        import zstandard
        b=zstandard.ZstdDecompressor().decompress(b,max_output_size=24*1024*1024)
    text=b.decode('utf-8-sig').strip()
    try:doc=json.loads(text)
    except json.JSONDecodeError:doc=[json.loads(line) for line in text.splitlines() if line.strip()]
    if isinstance(doc,list):return doc,{},None
    if doc.get('format')=='s42-majsoul-finished-v1':
        events,scores=convert(doc);return events,doc,scores
    raise ValueError('请选择助手导出的 S42-*.json 或 MJAI 四人牌谱')

TILES=[str(n)+s for s in 'mps' for n in range(1,10)]+list('ESWNPFC')+['5mr','5pr','5sr']
def tile(t):
    if t in list('ESWNPFC'):return '东南西北白发中'['ESWNPFC'.index(t)]
    return ('赤' if t.endswith('r') else '')+'一二三四五六七八九'[int(t[0])-1]+{'m':'万','s':'条','p':'筒'}[t[1]]
def act(i,ctx,select=False):
    if i<37:return ('选杠牌 ' if select else '打 ')+tile(TILES[i])
    if i in (38,39,40) and ctx.get('tile'):
        t=ctx['tile'];lo=int(t[0])-(i-38)
        if t[1:2] in ('m','p','s') and 1<=lo<=7:
            return '吃 '+''.join('一二三四五六七八九'[lo+k-1] for k in range(3))+{'m':'万','s':'条','p':'筒'}[t[1]]
    return {37:'立直',38:'吃（来牌居低）',39:'吃（来牌居中）',40:'吃（来牌居高）',41:'碰',42:'杠',43:'和牌',44:'九种九牌',45:'跳过'}[i]
def sig(obs,mask):
    return hashlib.blake2b(obs.tobytes()+mask.tobytes(),digest_size=16).digest()
def contexts(events,seat):
    p=libriichi.state.PlayerState(seat);ret=collections.defaultdict(collections.deque)
    for i,original in enumerate(events):
        e=dict(original)
        if e['type']=='start_kyoku':e['tehais']=[h if j==seat else ['?']*13 for j,h in enumerate(e['tehais'])]
        if e['type']=='tsumo' and e['actor']!=seat:e['pai']='?'
        c=p.update(json.dumps(e))
        if not c.can_act:continue
        for select in ([False,True] if c.can_ankan or c.can_kakan else [False]):
            o,m=p.encode_obs(4,select)
            ret[sig(o,m)].append(dict(event=i,kind=e['type'],tile=e.get('pai'),select=select))
    return ret
def hand_label(o):
    hand=[]
    for i,count in enumerate(o[:4].sum(0).astype(int)):
        for j in range(count):
            t=TILES[i]
            if i in [4,13,22] and j==0 and o[4+i//9,0]>.5:t+='r'
            hand.append(tile(t))
    return ' '.join(hand)
def review(file,seat,out):
    events,meta,final=read_replay(file)
    names=events[0].get('names',[])
    if seat not in range(4):
        raise ValueError('请选择自己的起始座位，东为 0，南为 1，西为 2，北为 3')
    raw='\n'.join(json.dumps(e,ensure_ascii=False) for e in events)
    rounds=[e for e in events if e['type']=='start_kyoku']
    if not rounds or any(len(e['tehais'])!=4 or any(len(h)!=13 for h in e['tehais']) for e in rounds):
        raise ValueError('只支持已结束的标准四人牌谱')
    if events[-1]['type']!='end_game':raise ValueError('请选已结束的牌谱')
    ctx=contexts(events,seat)
    games=libriichi.dataset.GameplayLoader(4,oracle=False).load_log(raw)
    g=next(g for g in games if g.take_player_id()==seat)
    obs,mask=np.asarray(g.take_obs(),np.float32),np.asarray(g.take_masks(),bool)
    actions,rounds_i,turns=g.take_actions(),list(g.take_at_kyoku()),list(g.take_at_turns())
    if not len(actions) or not np.all(mask[np.arange(len(actions)),actions]):raise ValueError('合法动作校验失败')
    if hashlib.file_digest((ROOT/'model.onnx').open('rb'),'sha256').hexdigest()!='30381bf21389e2d25d3edf48fed11bf772336ef3daeee67d1bdae7fb9dd30cb4':raise ValueError('模型文件校验失败')
    opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1
    net=ort.InferenceSession(str(ROOT/'model.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
    results=[];times=[]
    for o,m in zip(obs,mask):
        start=time.perf_counter()
        q=net.run(None,{'obs':o[None],'mask':m[None]})[0][0]
        times.append(1000*(time.perf_counter()-start))
        if not np.isfinite(q[m]).all():raise ValueError('模型合法动作分数异常')
        results.append(q)
    rows=[]
    for j,(o,m,q,true) in enumerate(zip(obs,mask,results,actions)):
        bucket=ctx.get(sig(o,m));context=bucket.popleft() if bucket else {}
        if m.sum()<=1:continue
        order=np.where(m)[0];order=order[np.argsort(-q[order],kind='stable')]
        top=int(order[0]);rd=rounds[rounds_i[j]]
        label={'E':'东','S':'南','W':'西','N':'北'}[rd['bakaze']]+str(rd['kyoku'])+'局 '+str(rd['honba'])+'本场'
        def display(a):return act(int(a),context,context.get('select',False))
        rows.append(dict(round=label,turn=turns[j],actual=display(true),best=display(top),same=true==top,
            gap=float(q[top]-q[true]),hand=hand_label(o),event=context.get('event'),alternatives='、'.join(display(a) for a in order[:3])))
    if not rows:raise ValueError('没有找到可比较的决策')
    esc=lambda x:html.escape(str(x))
    agree=sum(r['same'] for r in rows)
    title='四人日麻 · S42 牌谱复盘'
    name=names[seat] if names else str(seat)
    date=datetime.fromtimestamp(meta['start'],timezone(timedelta(hours=8))).strftime('%Y-%m-%d %H:%M') if meta.get('start') else '本地 MJAI 牌谱'
    topdiff=sorted((r for r in rows if not r['same']),key=lambda r:-r['gap'])[:5]
    def line(r):
        return '<tr><td>'+esc(r['round'])+'<br>第 '+str(r['turn'])+' 巡</td><td>'+esc(r['actual'])+'</td><td><b>'+esc(r['best'])+'</b></td><td>'+format(r['gap'],'.3f')+'</td><td>'+esc(r['hand'])+'</td></tr>'
    def table(data):return '<div class="scroll"><table><thead><tr><th>场面</th><th>你的选择</th><th>S42 首选</th><th>Q 值差</th><th>当时暗手</th></tr></thead><tbody>'+''.join(map(line,data))+'</tbody></table></div>'
    summary=f'{esc(name)} · {date} · {len(rounds)} 小局'+(f' · 终局 {final[seat]:,} 点' if final else '')
    content='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>body{margin:32px auto;max-width:1160px;padding:0 20px;background:#f2f5f2;color:#18312e;font:15px/1.6 system-ui,sans-serif}h1{font-size:29px}h2{font-size:19px;margin-top:26px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;background:white}th,td{padding:9px 12px;text-align:left;border-bottom:1px solid #d9e3df}th{white-space:nowrap}td:last-child{min-width:220px;font-size:13px}b{color:#146653}summary{cursor:pointer}</style><h1>'+title+'</h1><p>'+summary+'</p><p>在有两个或更多合法动作的 '+str(len(rows))+' 次决策中，你与 S42 首选一致 '+str(agree)+' 次。</p><h2>优先回看的分歧</h2><p>按 S42 首选与实际动作的 Q 值差排序。差值表示模型的偏好强度，不能换算成损失点数或胜率。</p>'+table(topdiff)+'<details><summary>展开全部 '+str(len(rows))+' 次决策</summary>'+table(rows)+'</details></html>'
    out.write_text(content,encoding='utf8')
    return dict(player=name,seat=seat,rounds=len(rounds),decisions=len(rows),agreed=agree,msMedian=round(statistics.median(times),2),ms95=round(float(np.percentile(times,95)),2),top=topdiff[:3],out=str(out))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('file',type=Path);p.add_argument('--seat',type=int,choices=range(4));p.add_argument('--out',type=Path)
    a=p.parse_args();print(json.dumps(review(a.file,a.seat,a.out or a.file.with_suffix('.S42.html')),ensure_ascii=False))

