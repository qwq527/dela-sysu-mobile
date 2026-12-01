// 首启引导：条款接受与向导完成状态存在主进程，向导步骤由各模块视图定义登记。
import { defineModule } from '../../app/module';
import { implement } from '../../core/protocol/contract';
import { configDirectory } from '../../core/config-files';
import { hostPorts } from '../../core/ports';
import { join } from 'node:path';
import { hasConsented, readSetting, writeSetting } from '../settings';
import { onboardingContract } from './contract';
import { installMagpiePlugin } from './main/magpie';

const completedKey = 'onboarding-completed';

export const onboardingModule = defineModule({
  id: 'onboarding',
  ipc: implement(onboardingContract, {
    state: () => ({ consented: hasConsented(), completed: readSetting(completedKey) === '1' }),
    complete: () => writeSetting(completedKey, '1'),
    installMagpiePlugin: () => {
      if (configDirectory() !== join(hostPorts().paths.home(), '.dela'))
        throw new Error('此版使用独立配置目录，请在模型服务中手动配置 Magpie 网关。');
      return installMagpiePlugin();
    },
  }),
});
