"""Normalize controller reports; older terminal tasks can use their own stdout."""
import re
def report_progress(job):
    progress=dict((job.get('evidence') or {}).get('progress') or {})
    if 'steps' in progress:return progress
    rows=[];total=0
    for i,line in enumerate((job.get('result') or {}).get('output','').splitlines()):
        if ' 目标：' in line:
            rows.append({'id':f"{job['request_id']}:stdout:{i}",'name':line.split(' 目标：')[0], 'state':'started'})
        elif line.startswith('反馈：') and rows:
            match=re.search(r'耗时\(s\)：\s*([0-9.]+)',line)
            if match:
                seconds=float(match[1]);total+=seconds*1000
                rows[-1].update(state='feedback',duration_seconds=seconds)
    progress.update(steps=rows[-120:],step_count=len(rows),motion_feedback_ms=round(total,3),report_basis='controller_stdout')
    return progress
