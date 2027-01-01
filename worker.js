const KV_KEY = "starflow_state_v1";

const DEFAULT_STATE = {
  settings: {
    name: "STARFLOW",
    heroTitle: "Твой цифровой мир начинается здесь",
    heroDesc:
      "Минималистичный магазин цифровых товаров и услуг. Быстрый выбор, моментальное оформление и удобное управление заказами прямо в Telegram и браузере.",
  },
  categories: [
    { id: "digital", name: "Цифровые наборы", active: true },
    { id: "design", name: "Дизайн и пресеты", active: true },
    { id: "services", name: "Услуги", active: true },
  ],
  products: [
    {
      id: "demo-1",
      name: "Цифровой набор ✦",
      description: "Базовый демонстрационный комплект для тестирования витрины StarFlow.",
      price: 150,
      icon: "✦",
      categoryId: "digital",
      active: true,
    },
    {
      id: "demo-2",
      name: "Пресеты «Ночная пустыня»",
      description: "Атмосферные цветокоррекции в тёмных лавандовых тонах для фото и видео.",
      price: 390,
      icon: "🌙",
      categoryId: "design",
      active: true,
    },
    {
      id: "demo-3",
      name: "UI-кит StarFlow",
      description: "Коллекция минималистичных карточек, кнопок и сеток в стиле Apple.",
      price: 590,
      icon: "◫",
      categoryId: "design",
      active: true,
    },
    {
      id: "demo-4",
      name: "Настройка Mini App",
      description: "Помощь с подключением Telegram Bot, Cloudflare Worker и базы KV.",
      price: 1200,
      icon: "⚡",
      categoryId: "services",
      active: true,
    },
  ],
  orders: [],
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,X-Admin-Key,Authorization",
      ...extraHeaders,
    },
  });
}

async function loadState(env) {
  if (!env.STARFLOW_KV) {
    throw new Error("Не привязано хранилище STARFLOW_KV в настройках Worker");
  }
  const raw = await env.STARFLOW_KV.get(KV_KEY, "json");
  if (!raw || typeof raw !== "object") {
    const initial = structuredClone(DEFAULT_STATE);
    await env.STARFLOW_KV.put(KV_KEY, JSON.stringify(initial));
    return initial;
  }
  return {
    settings: { ...DEFAULT_STATE.settings, ...(raw.settings || {}) },
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    products: Array.isArray(raw.products) ? raw.products : [],
    orders: Array.isArray(raw.orders) ? raw.orders : [],
  };
}

async function saveState(env, state) {
  await env.STARFLOW_KV.put(KV_KEY, JSON.stringify(state));
}

function isAdmin(request, env) {
  const expected = env.ADMIN_KEY;
  if (!expected) return false;
  const headerKey =
    request.headers.get("X-Admin-Key") ||
    request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ||
    "";
  return headerKey.length > 0 && headerKey === expected;
}

async function readJson(request) {
  const text = await request.text();
  if (!text || !text.trim()) return {};
  return JSON.parse(text);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type,X-Admin-Key,Authorization",
        },
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();

    try {
      // --- PUBLIC API ---
      if (path === "/api/health" && method === "GET") {
        return json({
          ok: true,
          testMode: String(env.TEST_MODE || "true") === "true",
          kvBound: Boolean(env.STARFLOW_KV),
        });
      }

      if (path === "/api/store" && method === "GET") {
        const state = await loadState(env);
        return json({
          settings: state.settings,
          categories: state.categories.filter((c) => c.active !== false),
          products: state.products.filter((p) => p.active !== false),
        });
      }

      if (path === "/api/orders" && method === "GET") {
        const userId = url.searchParams.get("userId") || "";
        const state = await loadState(env);
        const orders = userId
          ? state.orders.filter((o) => o.userId === userId)
          : [];
        return json({ orders });
      }

      if (path === "/api/orders" && method === "POST") {
        const body = await readJson(request);
        const state = await loadState(env);
        const product = state.products.find((p) => p.id === body.productId);

        const order = {
          id: "SF-" + Math.random().toString(36).slice(2, 7).toUpperCase(),
          productId: product ? product.id : String(body.productId || ""),
          productName: product
            ? product.name
            : String(body.productName || "Цифровой товар").slice(0, 120),
          price: product ? Number(product.price) : Number(body.price || 0),
          userId: String(body.userId || "test-user").slice(0, 64),
          userName: String(body.userName || "Tester").slice(0, 80),
          status: "Тестовый заказ",
          createdAt: Date.now(),
        };

        state.orders.push(order);
        await saveState(env, state);
        return json({ order }, 201);
      }

      // --- ADMIN API ---
      if (path.startsWith("/api/admin")) {
        if (!isAdmin(request, env)) {
          return json({ error: "Неверный ключ администратора" }, 401);
        }

        const state = await loadState(env);

        if (path === "/api/admin/data" && method === "GET") {
          return json(state);
        }

        if (path === "/api/admin/settings" && method === "PUT") {
          const body = await readJson(request);
          state.settings = {
            name: String(body.name || "STARFLOW").slice(0, 60),
            heroTitle: String(body.heroTitle || state.settings.heroTitle).slice(0, 140),
            heroDesc: String(body.heroDesc || state.settings.heroDesc).slice(0, 400),
          };
          await saveState(env, state);
          return json({ settings: state.settings });
        }

        if (path === "/api/admin/products" && method === "POST") {
          const body = await readJson(request);
          const product = {
            id: "prod-" + Date.now().toString(36),
            name: String(body.name || "Без названия").slice(0, 120),
            description: String(body.description || "").slice(0, 400),
            price: Math.max(0, Number(body.price || 0)),
            icon: String(body.icon || "✦").slice(0, 300),
            categoryId: String(body.categoryId || "digital"),
            active: body.active !== false,
          };
          state.products.push(product);
          await saveState(env, state);
          return json({ product }, 201);
        }

        const prodMatch = path.match(/^\/api\/admin\/products\/([^/]+)$/);
        if (prodMatch) {
          const id = decodeURIComponent(prodMatch[1]);
          const idx = state.products.findIndex((p) => p.id === id);
          if (idx === -1) return json({ error: "Товар не найден" }, 404);

          if (method === "PATCH" || method === "PUT") {
            const body = await readJson(request);
            state.products[idx] = {
              ...state.products[idx],
              ...(body.name !== undefined ? { name: String(body.name).slice(0, 120) } : {}),
              ...(body.description !== undefined
                ? { description: String(body.description).slice(0, 400) }
                : {}),
              ...(body.price !== undefined ? { price: Math.max(0, Number(body.price)) } : {}),
              ...(body.icon !== undefined ? { icon: String(body.icon).slice(0, 300) } : {}),
              ...(body.categoryId !== undefined ? { categoryId: String(body.categoryId) } : {}),
              ...(body.active !== undefined ? { active: Boolean(body.active) } : {}),
            };
            await saveState(env, state);
            return json({ product: state.products[idx] });
          }

          if (method === "DELETE") {
            state.products.splice(idx, 1);
            await saveState(env, state);
            return json({ ok: true });
          }
        }

        if (path === "/api/admin/categories" && method === "POST") {
          const body = await readJson(request);
          const category = {
            id: "cat-" + Date.now().toString(36),
            name: String(body.name || "Категория").slice(0, 80),
            active: body.active !== false,
          };
          state.categories.push(category);
          await saveState(env, state);
          return json({ category }, 201);
        }

        const catMatch = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
        if (catMatch) {
          const id = decodeURIComponent(catMatch[1]);
          const idx = state.categories.findIndex((c) => c.id === id);
          if (idx === -1) return json({ error: "Категория не найдена" }, 404);

          if (method === "PUT" || method === "PATCH") {
            const body = await readJson(request);
            if (body.name !== undefined) {
              state.categories[idx].name = String(body.name).slice(0, 80);
            }
            if (body.active !== undefined) {
              state.categories[idx].active = Boolean(body.active);
            }
            await saveState(env, state);
            return json({ category: state.categories[idx] });
          }

          if (method === "DELETE") {
            state.categories.splice(idx, 1);
            await saveState(env, state);
            return json({ ok: true });
          }
        }

        const orderMatch = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
        if (orderMatch && (method === "PATCH" || method === "PUT")) {
          const id = decodeURIComponent(orderMatch[1]);
          const order = state.orders.find((o) => o.id === id);
          if (!order) return json({ error: "Заказ не найден" }, 404);
          const body = await readJson(request);
          order.status = String(body.status || order.status).slice(0, 60);
          await saveState(env, state);
          return json({ order });
        }

        return json({ error: "Админ-маршрут не найден" }, 404);
      }

      // --- STATIC ASSETS (index.html и прочие файлы) ---
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return json({ error: "Маршрут не найден" }, 404);
    } catch (err) {
      return json({ error: err?.message || "Внутренняя ошибка сервера" }, 500);
    }
  },
};
