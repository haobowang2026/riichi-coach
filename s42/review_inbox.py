"""Review only automatically archived, finished matches from the user's Edge."""
import argparse
import json
import os
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from review import TILES, act, np
from record import tile
from visible_state import read_model, call_parts, visible_steps

EVENTS = {'eclipse': '宝牌双刃', 'fever': '宝牌狂热', 'chant': '咏唱之战', 'asura': '修罗之战', 'stars': '占星之战',
          'dragon': '龙之目玉', 'stake': '背水之战', 'comeback': '下克上', 'blood': '赤羽之战', 'wild': '万象修罗',
          'opened': '配牌明牌', 'mirror': '明镜之战', 'night': '暗夜之战', 'fate': '天命之战', 'arcana': '幻境传说',
          'burst': '魂之一击', 'vulture': '强夺之战', 'ancient': '乱斗之间（古役场）', 'other': '其他活动'}

def event_rule(rd):
    for row in rd['events']:
        dec = row.get('decision') or {}
        rule = dec.get('display', {}).get('last', {}).get('eventRule', dec.get('eventRule'))
        if rule in EVENTS:
            return EVENTS[rule]

def actual_choice(next_move, me, opportunity):
    typ = next_move['type']
    if typ == 'discard' and next_move['seat'] == me:
        return 37 if next_move['reach'] else TILES.index(tile(next_move['tile']))
    if typ in ('chi', 'pon', 'daiminkan') and next_move['seat'] == me:
        if typ != 'chi':
            return 41 if typ == 'pon' else 42
        _, taken, used = call_parts(next_move)
        return 38 + sum(int(t[0]) < int(taken[0]) for t in used)
    if typ in ('ankan','kakan') and next_move['seat'] == me:
        return 42
    if typ == 'win' and any(w['seat'] == me for w in next_move['winners']):
        return 43
    if typ == 'draw' and opportunity['kind'] in ('call','win'):
        return 45
    return None

def turn_rows(rd, me, net):
    events = rd['events']
    if not events or events[0]['move']['type'] != 'start' or events[-1]['move']['type'] not in ('win','draw_end'):
        raise ValueError('小局起止记录不全')
    if any(b['step'] != a['step']+1 for a,b in zip(events,events[1:])):
        raise ValueError('小局存在缺步')
    comparisons = []
    for i,(row,candidate,player) in enumerate(visible_steps(rd,me)):
        dec=row.get('decision')
        if not dec or not candidate.can_act or i+1 >= len(events):
            continue
        actual=actual_choice(events[i+1]['move'],me,dec)
        obs,mask=player.encode_obs(4,False)
        if actual is None or not mask[actual] or sum(mask)<=1:
            continue
        obs=np.asarray(obs,np.float32)
        mask=np.asarray(mask,bool)
        q=net.run(None,{'obs':obs[None],'mask':mask[None]})[0][0]
        legal=np.flatnonzero(mask)
        if not np.isfinite(q[legal]).all(): raise ValueError('模型输出无效')
        best=int(legal[np.argmax(q[legal])])
        context={'tile':tile(dec['tile']) if dec.get('tile') else None}
        rivals=[v for j,v in enumerate(dec['scores']) if j!=me]
        comparisons.append(dict(turn=dec['turn'],actual=act(actual,context),best=act(best,context),same=best==actual,
            gap=round(float(q[best]-q[actual]),3),gapToLeader=max(rivals)-dec['scores'][me],
            threats=dec['threats'],hand=dec['hand'],wall=dec['wall']))
    return comparisons

def report(doc,net):
    if doc.get('format')!='riichi-coach-game-v1' or not doc.get('final'):
        raise ValueError('输入不是已结算的教练记录')
    n,me=doc['players'],doc.get('seat')
    final=doc['final']
    order=final.get('order')
    scores=final.get('scores')
    place=order.index(me)+1 if order and me in order else None
    if place is None and scores and isinstance(me,int) and scores.count(scores[me])==1:
        place=1+sum(v>scores[me] for v in scores)
    result=dict(id=doc['id'],endedAt=doc['endedAt'],players=n,place=place,seat=me,finalScores=scores,
                beganAtFirst=doc['beganAtFirst'],hands=len(doc['rounds']),decisions=0,agreed=0,disagreements=[],omitted=[])
    for i,rd in enumerate(doc['rounds'],1):
        event = event_rule(rd)
        if event:
            result['omitted'].append({'round': i, 'reason': event + '使用活动计分，原牌谱保留了当巡建议'})
            continue
        if n!=4 or me is None:
            result['omitted'].append({'round':i,'reason':'S42仅支持已识别本座的四麻'});continue
        try:
            rows=turn_rows(rd,me,net)
        except (ValueError,KeyError,IndexError,RuntimeError) as e:
            result['omitted'].append({'round':i,'reason':str(e)[:140]});continue
        result['decisions']+=len(rows);result['agreed']+=sum(x['same'] for x in rows)
        label='东南西北'[rd['wind']]+str(rd['dealer']+1)+'局 '+str(rd['honba'])+'本场'
        for x in rows:
            if not x['same']: result['disagreements'].append(dict(round=label,**x))
    result['disagreements'].sort(key=lambda x:-x['gap'])
    return result

def atomic_json(file,data):
    tmp=file.with_name(file.name+'.'+uuid.uuid4().hex+'.tmp')
    try:
        tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
        os.replace(tmp,file)
    finally:
        tmp.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--inbox',type=Path,required=True)
    p.add_argument('--out',type=Path,default=ROOT/'记录')
    p.add_argument('--ack',nargs='+',metavar='MATCH_ID')
    args=p.parse_args()
    inbox=args.inbox
    args.out.mkdir(parents=True,exist_ok=True)
    ledger=args.out/'已送达.json'
    acknowledged=set(json.loads(ledger.read_text(encoding='utf8'))) if ledger.exists() else set()
    if args.ack:
        for ident in args.ack:
            if str(uuid.UUID(ident))!=ident or not (args.out/(ident+'.review.json')).is_file():
                raise ValueError('只能确认已生成复盘的对局')
            acknowledged.add(ident)
        atomic_json(ledger,sorted(acknowledged))
        return
    net=None;summary=[];errors=[]
    for path in sorted(inbox.glob('*.json')):
        try:
            ident=str(uuid.UUID(path.stem))
        except ValueError:
            continue
        out=args.out/(ident+'.review.json')
        if out.exists() and out.stat().st_mtime_ns>=path.stat().st_mtime_ns:
            continue
        try:
            with path.open(encoding='utf8') as src:doc=json.load(src)
            if doc.get('id')!=ident:raise ValueError('记录编号不匹配')
            if doc.get('players')==4 and net is None and any(not event_rule(rd) for rd in doc['rounds']):net=read_model()
            r=report(doc,net);atomic_json(out,r)
            summary.append(dict(file=out.name,place=r['place'],decisions=r['decisions'],partial=bool(r['omitted']) or not r['beganAtFirst']))
        except (OSError,ValueError,KeyError,IndexError,RuntimeError) as e:
            errors.append(dict(file=path.name,error=str(e)[:180]))
    pending=[f.name for f in sorted(args.out.glob('*.review.json')) if f.name.split('.')[0] not in acknowledged]
    print(json.dumps(dict(updated=summary,pending=pending,errors=errors),ensure_ascii=False))

if __name__=='__main__': main()
