export function coordinateScene(task, frame) {
  const observation = task?.observations?.find(o => o.observation_id === frame?.observation_id);
  const actual = observation?.selection_basis === 'controller_passed_screen_or_execution' ? observation.selected : null;
  const sameTask = frame?.task_id === task?.task_id;
  const completed = sameTask ? task?.completed_colors || [] : [];
  const activeTarget = sameTask && actual && !completed.includes(actual.color) ? actual : null;
  return { ...task, color: activeTarget?.color,
    x_mm: activeTarget?.x_mm, y_mm: activeTarget?.y_mm,
    recognized_points: (frame?.recognized_points || []).filter(p => !completed.includes(p.color)),
    completed_colors: completed,
    status: task?.kind === 'preview' ? 'detected' : task?.status };
}

export function progressText(task, frame) {
  if (!task) return '等待任务';
  if (frame?.task_id !== task.task_id) return '等待本任务拍照；当前保留上一张照片的位置';
  const count = frame?.recognized_points?.length || 0;
  const active = ['running','queued','stopping'].includes(task.status);
  const step = task.progress?.step;
  const state = active ? (step ? `最近控制步骤：${step}` : '照片已更新，等待控制步骤')
    : task.status === 'succeeded' ? '控制流程已完成' : task.status === 'detected' || task.kind === 'preview' ? '识别预览完成' : '任务已停止，请查看任务结果';
  const complete = task.completed_colors?.length || 0;
  const remaining = coordinateScene(task,frame).recognized_points.length;
  return `原照片识别 ${count} 块 · 抓取区显示 ${remaining} 块 · ${state} · 控制器记录完成 ${complete} 块（实际投放待现场核对）`;
}
