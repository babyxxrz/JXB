// Pure UI policy: these capabilities never infer hardware readiness.
export function controls(s) {
  const available=s.online && !s.busy && !s.posting;
  return {
    start:!!(available && s.motionEnabled && !s.recovery && !s.uncertain),
    check:!!available,
    preview:!!available,
    stop:!!(s.online && s.activeTask && !s.posting),
  };
}
