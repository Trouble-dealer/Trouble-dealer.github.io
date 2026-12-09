export type BackendFailure = { message: string; code?: string; status?: number };

export function isAuthServiceFailure(error: BackendFailure): boolean {
  return (error.status ?? 0) >= 500 || ['signup_disabled', 'email_provider_disabled', 'email_address_not_authorized'].includes(error.code ?? '');
}

export function backendError(error: BackendFailure, context: 'comment' | 'lounge' | 'auth' = 'comment'): string {
  const code = error.code ?? '';
  if (code === 'invalid_credentials') return '邮箱或密码不正确，请检查后重试。';
  if (code === 'email_not_confirmed') return '请先打开注册验证邮件，完成邮箱验证后再登录。';
  if (code === 'user_already_exists') return '这个邮箱可能已经注册，请登录或重设密码。';
  if (code === 'weak_password') return '密码强度不足，请使用至少 12 位的不同字符组合。';
  if (code === 'signup_disabled') return '注册服务暂未开放，请稍后再来或联系博主。';
  if (code === 'email_provider_disabled') return '邮箱登录服务暂时不可用，请联系博主。';
  if (code === 'email_address_invalid') return '邮箱格式不正确，请检查后重试。';
  if (code === 'email_address_not_authorized') return '发信服务暂时无法向此邮箱发送验证邮件，请联系博主。';
  if (context === 'auth' && /sending.*(?:email|mail)|(?:email|mail).*sending|smtp/i.test(error.message)) {
    return '验证或重设邮件暂时发送失败，本次操作尚未完成。请稍后重试，或联系博主检查发信服务。';
  }
  if (context === 'auth' && /database error/i.test(error.message)) return '账户服务暂时无法保存信息，请稍后重试或联系博主。';
  if (code === 'over_email_send_rate_limit') return '邮件发送过于频繁，请稍后重试，避免连续重复发送。';
  if (code === 'over_request_rate_limit' || error.status === 429) return '操作过于频繁，请稍后重试。';
  if (code === 'otp_expired' || code === 'flow_state_expired' || code === 'flow_state_not_found') return '链接已过期或不是在发起请求的浏览器中打开，请重新发送邮件。';
  if (error.message.includes('comment_rate_limit')) return '评论间隔至少 30 秒，每小时最多提交 10 条。请稍后重试。';
  if (error.message.includes('lounge_rate_limit')) return '请留 3 秒交流间隔，每小时最多发送 60 条消息。';
  if (error.message.includes('verified_email_required')) return context === 'lounge' ? '请先验证邮箱，再发送消息。' : '请先验证邮箱，再提交评论。';
  if (error.message.includes('comment_name_required')) return '请在账户页设置 2～40 字的公开昵称。';
  if (code === '23503') return context === 'lounge' ? '回复的消息已不存在，请取消回复后重新发送。' : '这篇文章的评论尚未开放，请稍后再试。';
  if (code === '23514') return context === 'lounge' ? '消息需要 1～4000 字，请检查内容与公开昵称。' : '请检查评论长度，正文需要 3～2000 字。';
  if (code === '42501') return '没有执行这项操作的权限，请确认登录状态。';
  if (code === '42P01' || code === 'PGRST205') return context === 'lounge' ? '聊天服务尚未完成初始化，请稍后再来。' : '评论服务尚未完成初始化，请联系博主。';
  if (context === 'auth' && (error.status ?? 0) >= 500) return '账户服务暂时出错，请稍后重试或联系博主。已填写的内容会保留。';
  return '请求未完成，请检查网络后重试；持续失败时可联系博主。';
}
