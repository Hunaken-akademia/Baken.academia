declare module "web-push" {
  export function sendNotification(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload?: string, options?: Record<string, unknown>): Promise<unknown>;
}
