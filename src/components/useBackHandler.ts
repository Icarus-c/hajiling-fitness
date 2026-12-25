import { useEffect, useRef } from "react";
import { useApp } from "../store";

/**
 * 页面内弹层（展开卡/引导气泡/向导步骤/详情展开）注册系统返回处理：
 * active 时返回键先关它，不退页不退桌面。handler 返回 true 表示已消费。
 */
export function useBackHandler(active: boolean, handler: () => boolean) {
  const { registerBackHandler } = useApp();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    return registerBackHandler(() => handlerRef.current());
  }, [active, registerBackHandler]);
}
