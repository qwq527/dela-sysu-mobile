import { ExternalLink } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Card } from '../../../ui/card';
import { campusServices } from './services';

const categories = ['校园', '课程', '学习'] as const;

export function CampusView() {
  return (
    <div className="mx-auto h-full w-full max-w-5xl overflow-y-auto px-6 py-6 max-md:px-4">
      <header className="mb-6 space-y-2">
        <h1 className="text-xl font-semibold">中大校园</h1>
        <p className="text-sm text-ink-3">校园和教学平台在默认浏览器打开，账号登录由各平台处理。</p>
      </header>
      <div className="space-y-6 pb-6">
        {categories.map((category) => (
          <section key={category} className="space-y-3" aria-label={category}>
            <h2 className="text-sm font-semibold">{category}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {campusServices
                .filter((service) => service.category === category)
                .map((service) => (
                  <Card key={service.id} variant="surface" className="flex items-start gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="text-sm font-medium">{service.name}</h3>
                      <p className="text-xs text-ink-3">{service.description}</p>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`在浏览器打开${service.name}`}
                      onClick={() => window.open(service.url)}
                    >
                      <ExternalLink className="size-4" />
                    </Button>
                  </Card>
                ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
