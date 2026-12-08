export function evaluateGateDecision(gate, prevOutcome, pauseRequested = false, unverified = false) {
  if (pauseRequested) {
    return {
      action: "pause",
      reason: "manual_pause",
      message: "已按要求暂停，看完本步结果后点「继续下一步」或「终止接力」。",
    };
  }
  if (prevOutcome?.status === "skipped") {
    return {
      action: "pause",
      reason: "prev_skipped",
      message: "上一阶段被人工跳过、没有真实执行结果，为避免把跳过当作正常产出，已暂停。请审核后决定放行、重试或终止。",
    };
  }
  if (unverified || prevOutcome?.deliveryUncertain || prevOutcome?.hasError) {
    const detail = unverified
      ? "本阶段执行结果未能核实，为避免误判已暂停。"
      : (prevOutcome?.hasError ? `上一阶段检测到异常（${prevOutcome.errorMessage || "执行出错"}）。` : "上一阶段投递状态未确认，为避免重复发送已暂停。");
    return {
      action: "pause",
      reason: prevOutcome?.hasError ? "error_blocked" : "unverified",
      message: `${detail}门禁已拦截：即使配置了「无条件自动进入」，出错或未核实的阶段也必须人工处置。请决定放行、重试或终止。`,
    };
  }
  if (gate === "manual_confirm") {
    return {
      action: "pause",
      reason: "manual_confirm",
      message: "已到达「人工审核放行」门禁，请确认上一阶段摘要无误后放行或终止。",
    };
  }
  return {
    action: "proceed",
    reason: gate === "auto_always" ? "auto_always" : "auto_on_clean",
    message: gate === "auto_always"
      ? "上一阶段确认无误，「无条件自动进入」门禁通过，自动续跑下一阶段。"
      : "上一阶段无错完成，「无错自动进入」门禁通过，自动续跑下一阶段。",
  };
}
