"use client";

import { Component, type ReactNode } from "react";

// 開單表單出錯時，不要整頁壞掉，直接把錯誤訊息顯示出來方便截圖查原因
export default class FormErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="p-4 rounded-xl bg-red-50 text-red-600">
        <p className="font-semibold mb-2">開單表單出錯了，請把這個畫面截圖給 Claude：</p>
        <pre className="text-xs whitespace-pre-wrap break-all">
          {`${error.name}: ${error.message}\n${(error.stack ?? "").split("\n").slice(1, 8).join("\n")}`}
          {"digest" in error && error.digest ? `\n錯誤代碼：${String(error.digest)}` : ""}
        </pre>
        <p className="text-xs mt-2">請按瀏覽器的重新整理一次，再展開上面「最近的開單錯誤紀錄」截圖。</p>
      </div>
    );
  }
}
