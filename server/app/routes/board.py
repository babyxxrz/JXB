"""Proxy the fixed board service; never proxy arbitrary URLs or motion routes."""
import asyncio
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from typing import Literal

router = APIRouter(prefix='/api/board', tags=['board-preview'])


def upstream(path, payload=None):
    base = os.environ.get('JXB_BOARD_URL', 'http://127.0.0.1:9101').rstrip('/')
    body = None if payload is None else json.dumps(payload).encode()
    request = Request(base + path, data=body, headers={'Content-Type': 'application/json'})
    try:
        with urlopen(request, timeout=5) as response:
            data = response.read(12 * 1024 * 1024 + 1)
            if len(data) > 12 * 1024 * 1024:
                raise HTTPException(502, '板端响应过大')
            if path == '/api/board/status' and response.headers.get('Date'):
                # HTTP Date and job.created_at both use the device clock; do not subtract PC wall time.
                from email.utils import parsedate_to_datetime
                payload = json.loads(data)
                device_now = parsedate_to_datetime(response.headers['Date']).timestamp() * 1000
                for job in payload.get('jobs', []):
                    start, finish = job.get('created_at'), job.get('finished_at')
                    if job.get('mode') == 'run' and isinstance(start, (int, float)) and not isinstance(job.get('elapsed_ms'),(int,float)):
                        end = finish * 1000 if isinstance(finish, (int, float)) else device_now
                        job['elapsed_ms'] = max(0, end - start * 1000)
                        job['elapsed_basis'] = 'device_http_date' if finish is None else 'device_task_duration'
                data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
            return response.status, response.headers.get_content_type(), data
    except HTTPError as exc:
        raise HTTPException(exc.code if exc.code in (400, 403, 404, 409, 503) else 502,
                            '板端拒绝请求：' + exc.read(4096).decode('utf-8', errors='replace'))
    except (URLError, TimeoutError, OSError) as exc:
        raise HTTPException(503, '开发板接入服务不可达，请检查服务和SSH隧道') from exc


async def json_response(path, payload=None):
    _, content_type, body = await asyncio.to_thread(upstream, path, payload)
    try:
        data = json.loads(body)
        if not isinstance(data, dict):
            raise ValueError()
        return data
    except ValueError as exc:
        raise HTTPException(502, '板端未返回有效对象') from exc


class CheckRequest(BaseModel):
    request_id: str = Field(min_length=1, max_length=100, pattern=r'^[A-Za-z0-9_-]+$')
    mode: Literal['ready', 'preview']


class TaskRequest(BaseModel):
    request_id: str = Field(pattern=r'^[0-9a-fA-F-]{36}$')
    instruction: str = Field(min_length=1, max_length=100)
    scene_confirmed: bool
    speed_profile: Literal["fast-v2"] = "fast-v2"
    handoff_profile: Literal["continuous-v3"] = "continuous-v3"
    layout_policy: Literal["nearest"] = "nearest"
    command_source: Literal["button", "voice", "voice_corrected", "manual_text"] = "button"
    recognized_text: str | None = Field(default=None,max_length=500)


class StopRequest(BaseModel):
    request_id: str = Field(pattern=r'^[0-9a-fA-F-]{36}$')


@router.post('/tasks')
async def start_task(task: TaskRequest):
    capability=await json_response('/api/board/status')
    supported=capability.get('supported_profiles') or {}
    if capability.get('nearest_execution_api') is not True or any(value not in supported.get(key,[]) for key,value in [('speed_profile','fast-v2'),('handoff_profile','continuous-v3'),('layout_policy','nearest')]):
        raise HTTPException(409,'板端高速最近优先接入未完成，未提交动作任务，不自动回退')
    payload=task.model_dump(exclude={'command_source','recognized_text'})
    data=await json_response('/api/robot/jobs', payload)
    if data.get('accepted'):
        from .real import archive
        archive.save_command_metadata(task.request_id,task.command_source,task.recognized_text)
    return data


@router.post('/stop')
async def stop_task(task: StopRequest):
    return await json_response('/api/robot/stop', task.model_dump())


def speech_upstream(body=None, kind='application/json'):
    from urllib.request import build_opener, ProxyHandler
    base=os.environ.get('JXB_BOARD_URL','http://127.0.0.1:9102').rstrip('/')
    path='/health' if body is None else '/transcribe'
    request=Request(base+'/api/board/speech'+path,data=body,headers={'Content-Type':kind})
    try:
        with build_opener(ProxyHandler({})).open(request,timeout=48) as response:
            payload=json.loads(response.read(128*1024))
            if not isinstance(payload,dict) or (body is not None and not isinstance(payload.get('text'),str)):
                raise ValueError('语音结果格式无效')
            return payload
    except HTTPError as exc:
        try:detail=json.loads(exc.read(4096)).get('detail','语音识别失败')
        except ValueError:detail='语音识别服务返回异常'
        raise HTTPException(exc.code if exc.code in (400,409,415,422,503) else 502,detail)
    except (OSError,ValueError) as exc:
        raise HTTPException(503,'语音服务连接失败，请检查板端服务及9102隧道') from exc


@router.get('/speech/health')
async def speech_health():
    return await asyncio.to_thread(speech_upstream)


from fastapi import Request as WebRequest
@router.post('/speech/transcribe')
async def transcribe_audio(request: WebRequest):
    kind=request.headers.get('content-type','')
    if not kind.startswith(('audio/','application/octet-stream')):
        raise HTTPException(415,'请提交音频')
    audio=bytearray()
    async for chunk in request.stream():
        audio.extend(chunk)
        if len(audio)>20*1024*1024:raise HTTPException(413,'音频不能超过20MB')
    if not audio:raise HTTPException(400,'音频为空')
    return await asyncio.to_thread(speech_upstream,bytes(audio),kind)


@router.get('/camera/frame')
async def camera_frame():
    _, content_type, body = await asyncio.to_thread(upstream, '/api/board/camera/frame')
    if content_type != 'image/jpeg':
        raise HTTPException(502, '相机返回格式错误')
    return Response(body, media_type='image/jpeg', headers={'Cache-Control':'no-store'})


@router.get('/status')
async def board_status():
    return await json_response('/api/board/status')


@router.post('/jobs')
async def board_job(job: CheckRequest):
    return await json_response('/api/board/jobs', job.model_dump())


@router.get('/photos/{request_id}')
async def board_photo(request_id: str):
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,100}', request_id):
        raise HTTPException(400, '任务编号格式无效')
    _, content_type, body = await asyncio.to_thread(upstream, '/api/board/photos/' + request_id)
    if content_type not in ('image/jpeg', 'image/png'):
        raise HTTPException(502, '板端照片格式无效')
    return Response(body, media_type=content_type, headers={'Cache-Control': 'no-store'})


class RecoveryRequest(StopRequest):
    operator_confirmed: bool


@router.post('/recovery')
async def recovery(task: RecoveryRequest):
    return await json_response('/api/robot/recovery', task.model_dump())


class DecisionRequest(StopRequest):
    decision_id: str = Field(pattern=r'^[0-9a-fA-F-]{36}$')
    action: Literal['continue','skip','cancel']

@router.post('/decision')
async def layout_decision(choice: DecisionRequest):
    return await json_response('/api/robot/decision',choice.model_dump())

@router.get('/decision-photo/{task_id}/{decision_id}')
async def decision_photo(task_id:str,decision_id:str):
    if not all(re.fullmatch(r'[0-9a-fA-F-]{36}',v) for v in (task_id,decision_id)):
        raise HTTPException(400,'照片编号无效')
    _,kind,body=await asyncio.to_thread(upstream,'/api/board/decision-photo/'+task_id+'/'+decision_id)
    if kind not in ('image/jpeg','image/png'):raise HTTPException(502,'照片格式错误')
    return Response(body,media_type=kind,headers={'Cache-Control':'no-store'})


class ReturnRequest(StopRequest):
    scene_confirmed: bool
    empty_gripper_confirmed: bool

@router.post('/return-observation')
async def return_observation(request:ReturnRequest):
    state=await json_response('/api/board/status')
    if state.get('return_observation_api') is not True:
        raise HTTPException(409,'板端尚未安装回拍照位接口，未发送动作')
    return await json_response('/api/robot/return-observation',request.model_dump())
