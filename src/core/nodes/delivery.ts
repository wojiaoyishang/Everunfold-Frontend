const errorLabels: Record<string, string> = {
  node_not_configured: "节点配置不完整",
  delivery_unavailable: "无法连接接收器",
  invalid_receipt: "接收回执不匹配",
  source_epoch_changed: "数据来源已变更",
  receiver_http_409: "接收器拒绝应用",
  delivery_failed: "投递失败",
};
export function deliveryErrorLabel(error: string) {
  return errorLabels[error] ?? error.replace(/^receiver_http_/, "接收器 HTTP ");
}
