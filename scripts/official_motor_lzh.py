"""Development-only daily official B/K archive ingestion. Requires libarchive and psql."""
import argparse, ctypes as c, ctypes.util, datetime as dt, json, os, pathlib, re, subprocess, time, unicodedata, urllib.request
def unpack(data, expected):
    a=c.CDLL(ctypes.util.find_library('archive'))
    def fn(name, ret, *args):
        f=getattr(a,name); f.restype=ret; f.argtypes=args; return f
    P=c.c_void_p
    h=fn('archive_read_new',P)()
    try:
        fn('archive_read_support_filter_all',c.c_int,P)(h)
        fn('archive_read_support_format_lha',c.c_int,P)(h)
        buf=c.create_string_buffer(data)
        if fn('archive_read_open_memory',c.c_int,P,P,c.c_size_t)(h,buf,len(data)) != 0: raise ValueError('archive open')
        entry=P()
        nxt=fn('archive_read_next_header',c.c_int,P,c.POINTER(P))
        if nxt(h,c.byref(entry)) != 0: raise ValueError('missing entry')
        name=fn('archive_entry_pathname',c.c_char_p,P)(entry).decode('ascii')
        if name.upper()!=expected.upper(): raise ValueError('unexpected filename '+name)
        read=fn('archive_read_data',c.c_ssize_t,P,P,c.c_size_t)
        chunk=c.create_string_buffer(65536); out=bytearray()
        while True:
            n=read(h,chunk,len(chunk))
            if n<0: raise ValueError('archive read error')
            if not n: break
            out.extend(chunk.raw[:n])
            if len(out)>4_000_000: raise ValueError('archive too large')
        if nxt(h,c.byref(entry))!=1: raise ValueError('extra entry')
        return bytes(out)
    finally: fn('archive_read_free',c.c_int,P)(h)
def parse(b,k):
    maps=[]
    for kind,data in [('B',b),('K',k)]:
        rows={};v=r=0
        for raw in data.splitlines():
            s=unicodedata.normalize('NFKC',raw.decode('cp932'))
            if m:=re.fullmatch(r'(\d{2})'+kind+r'BGN',s): v=int(m[1]);r=0
            if m:=re.fullmatch(r'\d{2}'+kind+r'END',s): v=r=0
            if m:=re.match(r'^\s*(\d{1,2})R\s+.*'+('電話投票締切' if kind=='B' else r'H\d+m'),s): r=int(m[1])
            if not (1<=v<=24 and 1<=r<=12): continue
            if kind=='B':
                m=re.match(r'^([1-6]) (\d{4}).*?([AB][12])\s+\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+\s+(\d+)',s)
                if not m: continue
                key=(v,r,int(m[1])); row=dict(reg=m[2],motor=int(m[4]),racer_class=m[3])
            else:
                m=re.match(r'^\s*(\S{2})\s+([1-6])\s+(\d{4})\s+(.*?)\s+(\d+)\s+(\d+)\s+(\d+\.\d+)\s+([1-6])\s+',s)
                if not m: continue
                key=(v,r,int(m[2]));row=dict(reg=m[3],motor=int(m[5]),name=m[4].replace(' ',''),exhibition=float(m[7]),course=int(m[8]),finish=m[1])
            if key in rows: raise ValueError('duplicate '+str(key))
            rows[key]=row
        maps.append(rows)
    b,k=maps
    if not b or not k: raise ValueError('empty parse')
    out=[]
    for key in sorted(b.keys()|k.keys()):
        p,q=b.get(key),k.get(key)
        row=dict(venue=key[0],race_no=key[1],lane=key[2],**(p or q))
        if not p or not q: row['issue']='unmatched'
        elif (p['reg'],p['motor'])!=(q['reg'],q['motor']): row['issue']='identity_mismatch'
        else: row.update(q)
        out.append(row)
    return out
def main():
    ap=argparse.ArgumentParser();ap.add_argument('date');ap.add_argument('--b');ap.add_argument('--k');ap.add_argument('--write',action='store_true');ap.add_argument('--sql',action='store_true');a=ap.parse_args()
    d=dt.date.fromisoformat(a.date); stamp=d.strftime('%y%m%d')
    if d>= (dt.datetime.now(dt.timezone.utc)+dt.timedelta(hours=9)).date(): raise ValueError('completed dates only')
    def psql(sql):
        url=os.environ['SUPABASE_DEV_DB_URL']
        if 'czvszhezzeksfftlorbz' not in url: raise ValueError('development project required')
        return subprocess.check_output(['psql',url,'-X','-At','-v','ON_ERROR_STOP=1'],input=sql,text=True).strip()
    if a.write and psql("select count(*) from private.suijin_lzh_daily_v1 where race_date='"+a.date+"';")!='0': print('already saved');return
    def get(kind,path):
        if path: return pathlib.Path(path).read_bytes()
        url=f'https://www1.mbrace.or.jp/od2/{kind}/{d:%Y%m}/{kind.lower()}{stamp}.lzh'
        with urllib.request.urlopen(url,timeout=30) as f: data=f.read(2_000_001)
        if len(data)>2_000_000: raise ValueError('download too large')
        return data
    b=get('B',a.b)
    if not a.k: time.sleep(5)
    k=get('K',a.k)
    rows=parse(unpack(b,'B'+stamp+'.TXT'),unpack(k,'K'+stamp+'.TXT'))
    sql="select private.suijin_lzh_ingest_v1('"+a.date+"',decode('"+b.hex()+"','hex'),decode('"+k.hex()+"','hex'),'"+json.dumps(rows,ensure_ascii=False).replace("'","''")+"'::jsonb);"
    if a.sql: print(sql)
    elif a.write: print(psql(sql))
    else: print(json.dumps(dict(rows=len(rows),matched=sum('issue' not in x for x in rows)),ensure_ascii=False))
if __name__=='__main__':main()
