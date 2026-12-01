import { defineView } from '../../../app/module';
import { registerMailPreset } from '../../../modules/mail/view';

export const sysuMailView = defineView({
  pages: {},
  start() {
    registerMailPreset({
      label: '中大学生邮箱',
      domain: 'mail2.sysu.edu.cn',
      server: {
        imapHost: 'imaphz.qiye.163.com',
        imapPort: 993,
        smtpHost: 'smtphz.qiye.163.com',
        smtpPort: 465,
      },
      passwordHint: '邮件客户端授权码',
    });
  },
});
