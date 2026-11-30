"""On-device S42 inference for Edge Native Messaging (stdin/stdout only)."""
import json
import struct
import sys
import time
from record import tile
from visible_state import TILES, ranked_actions, read_model, same_hand, visible_steps

def choose(request, net):
    rd, me = request['round'], request['seat']
    events = rd['events']
    if not 1 <= len(events) <= 256 or events[-1]['step'] != request['step']:
        raise ValueError('invalid decision window')
    last = None
    for last in visible_steps(rd, me):
        pass
    if last is None:
        return None
    row, candidate, player = last
    if row['step'] != request['step'] or not candidate.can_act or not same_hand(player,request['hand']):
        return None
    options = request['options']
    if not 1 <= len(options) <= 64:
        return None
    for code in ranked_actions(player,net):
        matches = [o for o in options if o['code']==code]
        if not matches:
            continue
        if code == 37:
            if not candidate.can_riichi:
                continue
            player.update(json.dumps(dict(type='reach',actor=me)))
            choices = {o['tileCode']:o for o in matches}
            for follow in ranked_actions(player,net):
                if follow in choices:
                    return {'key':choices[follow]['key'],'reach':True}
            return None
        if code == 42 and request['kind'] in ('rank','kan'):
            choices = {o['tileCode']:o for o in matches if
                       (o['type']==4 and candidate.can_ankan) or (o['type']==6 and candidate.can_kakan)}
            if len(choices)==1:
                return {'key':next(iter(choices.values()))['key']}
            if not choices:
                continue
            for target in ranked_actions(player,net,select_kan=True):
                if target in choices:
                    return {'key':choices[target]['key']}
            return None
        selected = matches[0]
        result = {'key':selected['key']}
        if code in (38,39,40,41):
            m = row['move']
            if m['type']!='discard' or m['seat']==me:
                return None
            player.update(json.dumps(dict(type='pon' if code==41 else 'chi',actor=me,target=m['seat'],
                                          pai=tile(m['tile']),consumed=[tile(t) for t in selected['used']])))
            result['follow']=[TILES[c] for c in ranked_actions(player,net) if c<37]
        return result
    return None

def send(obj):
    body=json.dumps(obj,separators=(',',':'),allow_nan=False).encode('utf8')
    sys.stdout.buffer.write(struct.pack('<I',len(body))+body)
    sys.stdout.buffer.flush()

def main():
    net=read_model()
    # Initialize the CPU execution path before advertising the local model.
    # Cloud mode never launches this process.
    from visible_state import np
    net.run(None, {'obs':np.zeros((1,1012,34),np.float32),'mask':np.ones((1,46),bool)})
    send({'ready':True,'model':'Mortal S42.8k'})
    while True:
        header=sys.stdin.buffer.read(4)
        if len(header)!=4:
            return
        size=struct.unpack('<I',header)[0]
        if not 0<size<=512*1024:
            return
        raw=sys.stdin.buffer.read(size)
        if len(raw)!=size:
            return
        request_id=None
        try:
            request=json.loads(raw)
            request_id=request['id']
            started=time.perf_counter()
            choice=choose(request,net)
            send({'id':request_id,'choice':choice,'modelMs':round(1000*(time.perf_counter()-started),1)})
        except (ValueError,KeyError,IndexError,TypeError,RuntimeError,OverflowError):
            send({'id':request_id,'choice':None})

if __name__=='__main__':
    main()
