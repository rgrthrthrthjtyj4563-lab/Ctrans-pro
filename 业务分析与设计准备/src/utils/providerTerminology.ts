/** 存量业务记录和会话可保留原角色或状态值，展示时统一名称。 */
export function providerDisplayText(text: string): string {
  return text.replace(/服务提供商|服务商/g, "服务提供方")
}
