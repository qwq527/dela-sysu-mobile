// 逸友区（SYSU community）只读浏览：公开接口，不需要登录；发帖/身份验证不在这一版。
const server = process.env.DELA_COMMUNITY_SERVER ?? 'https://api.sysuschedule.cn';

export interface CommunityAttachment {
  name: string;
  size: number;
}

export interface CommunityPost {
  id: string;
  title: string;
  body: string;
  kind: 'discussion' | 'material';
  course: string;
  tags: string[];
  author: string;
  createdAt: string;
  attachments: CommunityAttachment[];
}

export interface CommunityPage {
  items: CommunityPost[];
  total: number;
  nextOffset: number | null;
}

interface RawPost {
  id?: string;
  title?: string;
  body?: string;
  kind?: string;
  course?: string;
  tags?: unknown;
  author?: { nickname?: string; id?: string };
  createdAt?: string;
  attachments?: { name?: string; size?: number }[];
}

function toPost(raw: RawPost): CommunityPost {
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? ''),
    body: String(raw.body ?? ''),
    kind: raw.kind === 'material' ? 'material' : 'discussion',
    course: String(raw.course ?? ''),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    author: String(raw.author?.nickname ?? '同学'),
    createdAt: String(raw.createdAt ?? ''),
    attachments: (raw.attachments ?? []).map((item) => ({
      name: String(item.name ?? ''),
      size: Number(item.size ?? 0),
    })),
  };
}

async function request(path: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${server}${path}`, {
      signal: AbortSignal.timeout(15_000),
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new Error('连不上逸友区，请检查网络后重试');
  }
  if (!response.ok) throw new Error(`逸友区返回 ${response.status}`);
  return response.json();
}

export interface CommunityQuery {
  query?: string;
  course?: string;
  offset?: number;
}

export async function listCommunityPosts({ query = '', course = '', offset = 0 }: CommunityQuery) {
  const params = new URLSearchParams({ query, course, offset: String(offset) });
  const body = (await request(`/v1/posts?${params}`)) as {
    items?: RawPost[];
    total?: number;
    nextOffset?: number | null;
  };
  return {
    items: (body.items ?? []).map(toPost),
    total: Number(body.total ?? 0),
    nextOffset: typeof body.nextOffset === 'number' ? body.nextOffset : null,
  } satisfies CommunityPage;
}

export async function readCommunityPost(id: string): Promise<CommunityPost> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('帖子 id 不合法');
  return toPost((await request(`/v1/posts/${id}`)) as RawPost);
}
