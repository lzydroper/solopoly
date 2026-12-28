import { z } from 'zod';

// 在首次创建对象校验器之前关闭动态代码生成，跳过严格 CSP 会拦截的 JIT 能力探测。
z.config({ jitless: true });

export { z };
