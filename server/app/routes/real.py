import asyncio
import time
import re
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from .. import db
from ..real_archive import Archive
from .board import upstream

router=APIRouter(prefix='/api/real',tags=['real-task-archive'])
archive=Archive(db.DATA_DIR)
connection={'status':'connecting','last_success_ms':None,'error':None,'board':None}


def sync_once():
    import json
    try:
        _,_,body=upstream('/api/board/status')
        data=json.loads(body)
        if data.get('service')!='online' or not isinstance(data.get('jobs'),list):
            raise ValueError('板端状态格式不符')
        archive.ingest(data['jobs'])
        existing={c['capture_id'] for c in archive.snapshot()['captures']}
        photo_errors=[]
        import hashlib
        for job in data['jobs']:
            key=job.get('request_id')
            for o in (job.get('evidence') or {}).get('observations',[]):
                image_id=hashlib.sha256((key+'\0'+o['observation_id']).encode()).hexdigest()
                if image_id in existing or not o.get('image_url'):continue
                # Only the fixed taskphoto path from the matching task may be requested.
                path=o['image_url']
                if not re.fullmatch(r'/api/board/taskphotos/[A-Za-z0-9_-]+/[0-9]+',path) or path.split('/')[-2]!=key:
                    photo_errors.append('板端照片路径不符');continue
                try:
                    _,kind,body=upstream(path)
                    archive.save_photo(key,o['observation_id'],kind,body)
                except Exception as exc:photo_errors.append(str(exc))
        connection.update(status='online',last_success_ms=int(time.time()*1000),error=None,
            board={k:data.get(k) for k in ('active_job','motion_enabled','recovery_required','evidence_api')},
            photo_errors=photo_errors)
    except Exception as exc:
        connection.update(status='disconnected',error=str(exc))


async def sync_loop():
    while True:
        await asyncio.to_thread(sync_once)
        await asyncio.sleep(1)


@router.get('/summary')
def summary():
    result=archive.snapshot()
    result['connection']=dict(connection)
    if result['connection']['last_success_ms'] and time.time()*1000-result['connection']['last_success_ms']>10000:
        result['connection']['status']='stale'
    return result


@router.get('/tasks')
def tasks():return archive.snapshot()['tasks']


@router.get('/captures')
def captures():return archive.snapshot()['captures']


@router.get('/tasks/{task_id}')
def task(task_id:str):
    row=next((t for t in archive.snapshot()['tasks'] if t['task_id']==task_id),None)
    if row is None:raise HTTPException(404,'真实任务不存在')
    return row


@router.get('/photos/{photo_id}')
def photo(photo_id:str):
    row=archive.photo(photo_id)
    if row is None:raise HTTPException(404,'本次抓拍尚未入库或不存在')
    return FileResponse(row[0],media_type=row[1],headers={'Cache-Control':'no-store'})
