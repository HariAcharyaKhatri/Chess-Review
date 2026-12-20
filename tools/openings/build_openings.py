"""Rebuild the supplied Chess Review data. Python 3.10+, chess==1.11.2.
Run with a directory of verified source files or use --fetch on a connected machine.
Always write to a fresh output directory. No opening or user game is uploaded.
"""
import re, sys, csv, json, hashlib, argparse, urllib.request
from pathlib import Path
from collections import Counter, defaultdict
from functools import lru_cache
import chess
parser = argparse.ArgumentParser()
parser.add_argument('inputs', type=Path)
parser.add_argument('output', type=Path)
parser.add_argument('--fetch',action='store_true')
args = parser.parse_args()
if chess.__version__ != "1.11.2": sys.exit("Use chess==1.11.2 for reproducible output")
sources = json.loads(Path(__file__).with_name('inputs.json').read_text(encoding='utf8'))
src, out = args.inputs, args.output
src.mkdir(exist_ok=True,parents=True)
out.mkdir(exist_ok=True,parents=True)
for fn,meta in sources['urls'].items():
    path = src / fn
    if not path.exists() and args.fetch:
        with urllib.request.urlopen(meta['url'],timeout=60) as conn:
            buf = conn.read()
        if hashlib.sha1(b'blob %d\0'%len(buf)+buf).hexdigest()!=meta['blob']:
            raise ValueError('Download integrity mismatch '+fn)
        path.write_bytes(buf)
    data = path.read_bytes()
    if hashlib.sha1(b'blob %d\0'%len(data)+data).hexdigest()!=meta['blob']:
        raise ValueError('Source mismatch '+fn)
def write(name, obj,pretty=False):
    (out/name).write_bytes((json.dumps(obj,ensure_ascii=False,indent=2 if pretty else None,
        separators=None if pretty else (',',':'))+'\n').encode())
def key(b):
    return ' '.join(b.fen(en_passant='legal').split()[:4])
root=key(chess.Board())
@lru_cache(None)
def advance(fen,token):
    board=chess.Board(fen+' 0 1')
    move=board.parse_san(token)
    if not move or move not in board.legal_moves: raise ValueError('invalid move')
    san=board.san(move)
    board.push(move)
    return san,move.uci(),key(board)
def replay(raw):
    tokens=re.sub(r'\d+\.(?:\.\.)?', ' ',raw).split()
    if not tokens: raise ValueError('no moves')
    fen=root
    sans=[]
    path=[]
    ucis=[]
    for tok in tokens:
        san,uci,nxt=advance(fen,tok)
        path.append((fen,uci,san,nxt))
        sans.append(san)
        ucis.append(uci)
        fen=nxt
    return ' '.join(sans),' '.join(ucis),path,fen
counts=Counter()
rows=[]
rejected=[]
index={}
primary={}
by_source=Counter()
def add(origin,ref,record,expected=None):
    counts[origin+'_input']+=1
    name=record['name'].strip()
    eco=record['eco'].strip()
    try:
        if not re.fullmatch(r'[ABCDE]\d\d',eco) or not name: raise ValueError('invalid metadata')
        if record.get('src')=='interpolated': raise ValueError('interpolated')
        san,uci,path,end=replay(record['moves'])
        if expected is not None:
            compare=chess.Board(expected)
            if not compare.is_valid() or key(compare)!=end: raise ValueError('terminal position mismatch')
    except ValueError as err:
        if origin!='extended': raise
        counts[origin+'_rejected']+=1
        rejected.append([ref,str(err)])
        return
    if uci in index:
        counts[origin+'_duplicate']+=1
        return
    counts[origin+'_new']+=1
    index[uci]=len(rows)
    by_source[origin+' / '+record.get('src','lichess')]+=1
    rows.append(({'eco':eco,'name':name,'moves':san},path,end,[origin,ref,record.get('src','lichess')]))
    primary.setdefault(end,len(rows)-1)
for i,item in enumerate(json.loads((src/'repo.json').read_text(encoding='utf8'))):
    add('baseline',i,item)
for x in 'abcde':
    with (src/(x+'.tsv')).open(encoding='utf8',newline='') as fd:
        for i,rec in enumerate(csv.DictReader(fd,delimiter='\t'),2):
            add('lichess',x+'.tsv:'+str(i),dict(rec,moves=rec['pgn']))
for x in 'ABCDE':
    with (src/('eco'+x+'.json')).open(encoding='utf8') as fd:
        for fen,rec in json.load(fd).items():
            add('extended','eco'+x+'.json | '+fen,rec,fen)
nodes={root:0}
edges=defaultdict(dict)
labels=defaultdict(list)
baseline_nodes=set()
baseline_edges=set()
baseline_ends=set()
for rowid,(r,path,end,prov) in enumerate(rows):
    labels[end].append(rowid)
    for fen,uci,san,nxt in path:
        nodes.setdefault(nxt,len(nodes))
        edge=edges[fen].setdefault(uci,[uci,san,nodes[nxt],rowid])
        assert edge[:3]==[uci,san,nodes[nxt]]
        if prov[0]=='baseline':
            baseline_nodes.update((fen,nxt))
            baseline_edges.add((fen,uci))
            baseline_ends.add(end)
graph=[[f,labels[f],sorted(edges[f].values())] for f in nodes]
counts.update({'lines':len(rows),'unique_names':len({a['name'] for a,*_ in rows}),
               'eco_codes':len({a['eco'] for a,*_ in rows}),'named_positions':len(primary),
               'graph_positions_incl_start':len(nodes),'legal_continuations':sum(map(len,edges.values())),
               'baseline_named_positions':len(baseline_ends),'baseline_graph_positions_incl_start':len(baseline_nodes),
               'baseline_legal_continuations':len(baseline_edges),'plies_replayed':sum(len(t[1]) for t in rows),
               'max_plies':max(len(t[1]) for t in rows),'lines_over_20_plies':sum(len(t[1])>20 for t in rows),
               'baseline_lines_over_20_plies':sum(len(t[1])>20 and t[3][0]=='baseline' for t in rows)})
write('openingsData.json',[r[0] for r in rows])
write('openingGraph.json',graph)
write('provenance.json',[r[3] for r in rows])
write('rejected.json',rejected,True)
(out/'LICENSE-eco.txt').write_bytes((src/'LICENSE').read_bytes())
manifest={'format':1,'counts':dict(counts),'sourceTotals':dict(by_source),
          'sourceCommits':{k:v for k,v in sources.items() if k!='urls'},
          'sha256':{f:hashlib.sha256((out/f).read_bytes()).hexdigest() for f in [
             'openingsData.json','openingGraph.json','provenance.json','rejected.json','LICENSE-eco.txt']}}
write('manifest.json',manifest,True)
print(json.dumps(manifest['counts'],indent=2))
print('Excluded:',rejected[:3])
