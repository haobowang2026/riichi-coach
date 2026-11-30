"""Convert a completed four-player Mahjong Soul export into local MJAI events."""
import base64
from collections import defaultdict
from datetime import datetime
import json

def vint(b,i):
    v=0
    for k in range(10):
        n=b[i];i+=1;v|=(n&127)<<(7*k)
        if n<128:return v,i
    raise ValueError('无效的牌谱整数')

def fields(b):
    out=defaultdict(list);i=0
    while i<len(b):
        tag,i=vint(b,i);num,typ=divmod(tag,8)
        if typ==0:v,i=vint(b,i)
        else:
            if typ==2:size,i=vint(b,i)
            elif typ in (1,5):size={1:8,5:4}[typ]
            else:raise ValueError('牌谱字段类型不支持')
            if i+size>len(b):raise ValueError('牌谱不完整')
            v=b[i:i+size];i+=size
        out[num].append(v)
    return out

def one(f,n,default=0):return f[n][0] if f[n] else default
def texts(f,n):return [b.decode() for b in f[n]]
def nums(f,n):
    out=[]
    for v in f[n]:
        if isinstance(v,int):out.append(v)
        else:
            i=0
            while i<len(v):k,i=vint(v,i);out.append(k)
    return [(v+2**31)%2**32-2**31 for v in out]
def tile(t):
    if len(t)!=2:raise ValueError('无效牌名 '+t)
    n,s=t
    if s=='z' and n in '1234567':return 'ESWNPFC'[int(n)-1]
    if s not in 'mps' or n not in '0123456789':raise ValueError('无效牌名 '+t)
    return ('5'+s+'r') if n=='0' else t

def actions(doc):
    packed=base64.b64decode(doc['data'],validate=True)
    wrapper=fields(packed)
    if not texts(wrapper,1)[0].endswith('.GameDetailRecords'):raise ValueError('未识别的回放')
    payload=fields(one(wrapper,2))
    encoded=payload[1] or [one(fields(x),3,b'') for x in payload[3]]
    for item in encoded:
        if item:
            w=fields(item);yield texts(w,1)[0].split('.')[-1],fields(one(w,2,b''))

def convert(doc):
    if not doc.get('data'):raise ValueError('该导出仅含远端地址，需要完整牌谱数据')
    names=['']*4
    for x in doc['seats']:names[x['seat']]=x['name']
    events=[dict(type='start_game',names=names,kyoku_first=0,aka_flag=True)]
    def add(kind,**kw):events.append(dict(type=kind,**kw))
    last=None;pending=None;doras=[];hands=[];final=None
    for name,f in actions(doc):
        seat=one(f,1)
        if pending is not None and name not in ('RecordHule','RecordNewRound'):
            add('reach_accepted',actor=pending);pending=None
        if name=='RecordNewRound':
            dealer=one(f,2);doras=texts(f,16) or texts(f,4)
            hands=[[tile(x) for x in texts(f,n)] for n in (7,8,9,10)]
            if len(hands[dealer])!=14 or sorted(map(len,hands))!=[13,13,13,14]:
                raise ValueError('仅支持标准四人发牌')
            draw=hands[dealer].pop()
            scores=nums(f,5);final=scores
            add('start_kyoku',bakaze='ESWN'[one(f,1)],kyoku=dealer+1,honba=one(f,3),
                kyotaku=one(f,6),oya=dealer,dora_marker=tile(doras[0]),scores=scores,tehais=[h[:] for h in hands])
            add('tsumo',actor=dealer,pai=draw);hands[dealer].append(draw);last=dealer;pending=None
        elif name in ('RecordDealTile','RecordDiscardTile','RecordChiPengGang','RecordAnGangAddGang'):
            d=texts(f,8 if name=='RecordDiscardTile' else 6) if name!='RecordChiPengGang' else []
            if d:
                for marker in d[len(doras):]:add('dora',dora_marker=tile(marker))
                doras=d
            if name=='RecordDealTile':
                p=tile(texts(f,2)[0]);hands[seat].append(p);add('tsumo',actor=seat,pai=p)
            elif name=='RecordDiscardTile':
                p=tile(texts(f,2)[0])
                if one(f,3) or one(f,9):add('reach',actor=seat);pending=seat
                hands[seat].remove(p);add('dahai',actor=seat,pai=p,tsumogiri=bool(one(f,5)));last=seat
            elif name=='RecordChiPengGang':
                tiles=list(map(tile,texts(f,3)));orig=nums(f,4)
                indexes=[i for i,l in enumerate(orig) if l!=seat]
                if len(orig)!=len(tiles) or len(indexes)!=1:raise ValueError('副露来源异常')
                k=indexes[0];used=[x for i,x in enumerate(tiles) if i!=k]
                for x in used:hands[seat].remove(x)
                add(['chi','pon','daiminkan'][one(f,2)],actor=seat,target=orig[k],pai=tiles[k],consumed=used)
            else:
                p=tile(texts(f,3)[0]);kind=one(f,2)
                if kind==3:
                    used=[x for x in hands[seat] if x.rstrip('r')==p.rstrip('r')]
                    if len(used)!=4:raise ValueError('暗杠数量异常')
                    for x in used:hands[seat].remove(x)
                    add('ankan',actor=seat,consumed=used)
                elif kind==2:
                    p=next(x for x in hands[seat] if x.rstrip('r')==p.rstrip('r'))
                    pon=next(e for e in reversed(events) if e['type']=='pon' and e['actor']==seat and e['pai'].rstrip('r')==p.rstrip('r'))
                    hands[seat].remove(p);add('kakan',actor=seat,pai=p,consumed=[pon['pai'],*pon['consumed']]);last=seat
                else:raise ValueError('未知杠类型')
        elif name=='RecordHule':
            final=nums(f,5);delta=nums(f,3)
            for idx,raw in enumerate(f[1]):
                h=fields(raw);who=one(h,4)
                add('hora',actor=who,target=who if one(h,5) else last,deltas=delta if idx==0 else [0]*4,
                    ura_markers=list(map(tile,texts(h,9))))
            add('end_kyoku');pending=None
        elif name in ('RecordLiuJu','RecordNoTile'):
            delta=[0]*4
            if name=='RecordNoTile':
                for data in f[3]:
                    h=fields(data);d=nums(h,3)
                    if len(d)==4:delta=[a+b for a,b in zip(delta,d)]
                    before=nums(h,2)
                    if len(before)==4:final=[a+b for a,b in zip(before,delta)]
            add('ryukyoku',deltas=delta);add('end_kyoku');pending=None
        else:raise ValueError('暂不支持该牌谱事件 '+name)
    if events[-1]['type']!='end_kyoku':raise ValueError('缺少终局记录')
    add('end_game')
    return events,final

