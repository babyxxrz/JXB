"""Durable real-task archive, independent of simulation events and statistics."""
import hashlib
import json
import math
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from .task_reports import report_progress


class Archive:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.path = self.root / 'real_tasks.sqlite3'
        self.photos = self.root / 'real_photos'
        self.photos.mkdir(exist_ok=True)
        with self.connect() as c:
            c.execute('CREATE TABLE IF NOT EXISTS command_metadata (id TEXT PRIMARY KEY, source TEXT NOT NULL, transcript TEXT)')
            c.execute('CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, payload TEXT NOT NULL, first_seen INTEGER NOT NULL)')
            c.execute('CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, task_id TEXT, observation_id TEXT, filename TEXT, content_type TEXT)')

    @contextmanager
    def connect(self):
        c = sqlite3.connect(self.path, timeout=10)
        try:
            with c:
                yield c
        finally:
            c.close()

    def save_command_metadata(self, key, source, transcript):
        with self.connect() as c:
            c.execute('INSERT OR IGNORE INTO command_metadata VALUES (?,?,?)',(key,source,transcript))

    def ingest(self, jobs):
        with self.connect() as c:
            for job in jobs:
                if not isinstance(job, dict) or not isinstance(job.get('request_id'), str) or job.get('mode') not in ('run','preview'):
                    continue
                key = job['request_id']
                old = c.execute('SELECT payload,first_seen FROM tasks WHERE id=?',(key,)).fetchone()
                value = dict(job)
                if old:
                    previous = json.loads(old[0])
                    # An older in-flight snapshot cannot erase an archived terminal result.
                    if previous.get('state') not in ('running','stopping') and value.get('state') in ('running','stopping'):
                        continue
                    if 'evidence' not in value and previous.get('evidence'):
                        value['evidence'] = previous['evidence']
                    if (value.get('evidence') or {}).get('pending') and previous.get('evidence'):
                        value['evidence'] = previous['evidence']
                    if value.get('state') in ('running','stopping') and not (value.get('evidence') or {}).get('observations') and (previous.get('evidence') or {}).get('observations'):
                        value['evidence'] = previous['evidence']
                c.execute('INSERT INTO tasks VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',
                          (key,json.dumps(value,ensure_ascii=False),old[1] if old else int(time.time()*1000)))

    def raw(self):
        with self.connect() as c:
            return [(json.loads(row[0]),row[1],row[2]) for row in c.execute('SELECT payload,first_seen,rowid FROM tasks ORDER BY first_seen DESC,rowid DESC LIMIT 500')]

    def save_photo(self, task_id, observation_id, content_type, body):
        if content_type not in ('image/jpeg','image/png') or len(body)>12*1024*1024:
            raise ValueError('照片格式或大小不符')
        if not (body.startswith(b'\xff\xd8') if content_type=='image/jpeg' else body.startswith(b'\x89PNG\r\n\x1a\n')):
            raise ValueError('照片内容与格式不符')
        key = hashlib.sha256((task_id+'\0'+observation_id).encode()).hexdigest()
        filename = key + ('.png' if content_type=='image/png' else '.jpg')
        temp = self.photos/(filename+'.tmp')
        temp.write_bytes(body)
        temp.replace(self.photos/filename)
        with self.connect() as c:
            c.execute('INSERT OR REPLACE INTO photos VALUES (?,?,?,?,?)',(key,task_id,observation_id,filename,content_type))
        return key

    def photo(self, key):
        with self.connect() as c:
            row=c.execute('SELECT filename,content_type FROM photos WHERE id=?',(key,)).fetchone()
        return (self.photos/row[0],row[1]) if row and (self.photos/row[0]).is_file() else None

    def snapshot(self):
        with self.connect() as c:
            images={(r[1],r[2]):r[0] for r in c.execute('SELECT id,task_id,observation_id FROM photos')}
        tasks=[]
        captures=[]
        for job,first_seen,receive_order in self.raw():
            key=job['request_id']; result=job.get('result') or {}
            ev=job.get('evidence') or {}
            observations=ev.get('observations') or []
            chosen=observations[-1] if observations else None
            target=chosen.get('selected') if chosen else None
            if not target and chosen and len(chosen.get('points',[]))==1:target=chosen['points'][0]
            target=target or {}
            def ms(value):
                return int(value*1000) if type(value) in (int,float) and math.isfinite(value) else None
            status={'interrupted':'stopped'}.get(job.get('state'),job.get('state'))
            if result.get('state')=='no_target':status='skipped'
            finish=ev.get('finish_reason',result.get('finish_reason'))
            if job.get('state')=='succeeded':
                if finish=='operator_cancelled':status='stopped'
                elif finish in ('operator_declined_requested_colour','operator_skipped_remaining') or ev.get('skipped_colors',result.get('skipped_colors')):status='skipped'
            with self.connect() as c:
                meta=c.execute('SELECT source,transcript FROM command_metadata WHERE id=?',(key,)).fetchone()
            row={'command_source':meta[0] if meta else 'unknown','recognized_text':meta[1] if meta else None,'task_id':key,'event_id':key+':'+str(job.get('state')),
                 'received_at_ms':first_seen,'receive_order':receive_order,
                 'kind':job['mode'],'status':status,'phase':job.get('phase'),
                 'color':target.get('color'),'x_mm':target.get('x_mm'),'y_mm':target.get('y_mm'),'z_mm':target.get('z_mm'),
                 'occurred_at_ms':ms(job.get('finished_at')) or ms(job.get('created_at')) or first_seen,
                 'started_at_ms':ms(job.get('created_at')),'finished_at_ms':ms(job.get('finished_at')),
                 'elapsed_ms':job.get('elapsed_ms'),'elapsed_basis':job.get('elapsed_basis'),
                 'time_basis':'controller_service' if job.get('created_at') else 'backend_first_seen',
                 'error_code':job.get('error'),'mode':'real','result_basis':'controller_only',
                 'speed_profile':job.get('speed_profile'),'handoff_profile':job.get('handoff_profile'),'layout_policy':job.get('layout_policy'),
                 'execution_profiles':ev.get('execution_profiles',{}),'sort_cycles':ev.get('sort_cycles',[]),
                 'instruction':job.get('instruction'),'completed_colors':ev.get('completed_colors',result.get('completed_colors',[])),
                 'skipped_colors':ev.get('skipped_colors',result.get('skipped_colors',[])),
                 'finish_reason':ev.get('finish_reason',result.get('finish_reason')),
                 'pending_decision':job.get('pending_decision'),
                 'physical_result_verified_by_sensor':False,'evidence_available':ev.get('available',False),
                 'progress':report_progress(job),'observations':observations,'primary_observation_id':chosen.get('observation_id') if chosen else None,
                 'source_log':ev.get('log_name') or result.get('log'),
                 'coordinate_basis':target.get('coordinate_basis'),
                 'capture_id':None}
            for observation in observations:
                image_key=images.get((key,observation['observation_id']))
                if image_key:
                    capture={'capture_id':image_key,'task_id':key,'observation_id':observation['observation_id'],
                        'captured_at_ms':observation.get('captured_at_ms'),'time_basis':observation.get('time_basis'),
                        'width':observation['width'],'height':observation['height'],
                        'image_url':'/api/real/photos/'+image_key,'simulated':False,
                        'received_at_ms':first_seen,'receive_order':receive_order,'observation_index':len(captures),
                        'recognized_points':observation.get('points',[]),
                        'position':'真实执行抓拍' if job['mode']=='run' else '真实识别预览',
                        'detections':[]}
                    captures.append(capture)
                    if chosen and observation['observation_id']==chosen['observation_id']:row['capture_id']=image_key
            tasks.append(row)
        # Device clocks can differ; keep their timestamps but choose latest by durable receiver order.
        tasks.sort(key=lambda t:(t['received_at_ms'],t['receive_order']),reverse=True)
        captures.sort(key=lambda c:(c['received_at_ms'],c['receive_order'],c['observation_index']),reverse=True)
        return {'tasks':tasks,'events':[t for t in tasks if t['kind']=='run'],'captures':captures,
                'limit':500,'source':'real_board_archive'}
