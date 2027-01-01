
const DEFAULT_DATA = {
  settings: {
    storeName: "StarFlow",
    heroText: "Твой цифровой мир начинается здесь."
  },
  categories: [
    { id: "digital", name: "Цифровые товары", active: true },
    { id: "services", name: "Услуги", active: true }
  ],
  products: [
    {
      id: "demo-1",
      name: "Цифровой набор",
      description: "Демонстрационный товар",
      price: 150,
      icon: "✦",
      categoryId: "digital",
      active: true
    },
    {
      id: "demo-2",
      name: "Премиум услуга",
      description: "Демонстрационная услуга",
      price: 250,
      icon: "◇",
      categoryId: "services",
      active: true
    }
  ],
  orders: []
};

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type,X-Admin-Key,X-Test-User"
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

function uid() {
  return crypto.randomUUID();
}

async function getData(env) {
  let data = await env.STARFLOW_KV.get(
    "starflow:data",
    "json"
  );

  if (!data) {
    data = structuredClone(DEFAULT_DATA);
    await saveData(env, data);
  }

  return data;
}

async function saveData(env, data) {
  await env.STARFLOW_KV.put(
    "starflow:data",
    JSON.stringify(data)
  );
}

function getUser(request, env) {
  if (env.TEST_MODE === "true") {
    const name =
      request.headers.get("X-Test-User") || "Tester";

    return {
      id: "test:" + name.slice(0, 32),
      name: name.slice(0, 32)
    };
  }

  return null;
}

function isAdmin(request, env) {
  const key = request.headers.get("X-Admin-Key");

  return Boolean(
    env.ADMIN_KEY &&
    key &&
    key === env.ADMIN_KEY
  );
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers
      });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/")) {
      return new Response(
        "StarFlow API is running",
        { headers }
      );
    }

    try {
      if (!env.STARFLOW_KV) {
        return response({
          error: "KV STARFLOW_KV is not configured"
        }, 500);
      }

      const data = await getData(env);
      const user = getUser(request, env);

      // HEALTH
      if (path === "/api/health") {
        return response({
          ok: true,
          mode: env.TEST_MODE === "true"
            ? "test"
            : "restricted"
        });
      }

      // PUBLIC STORE
      if (
        path === "/api/store" &&
        request.method === "GET"
      ) {
        return response({
          settings: data.settings,
          categories: data.categories.filter(
            x => x.active !== false
          ),
          products: data.products.filter(
            x => x.active !== false
          )
        });
      }

      // CREATE TEST ORDER
      if (
        path === "/api/orders" &&
        request.method === "POST"
      ) {
        if (!user) {
          return response({
            error: "Test mode is disabled"
          }, 401);
        }

        const body = await request.json();

        const product = data.products.find(
          x => x.id === body.productId &&
          x.active !== false
        );

        if (!product) {
          return response({
            error: "Product not found"
          }, 404);
        }

        const order = {
          id: uid().slice(0, 8),
          productId: product.id,
          productName: product.name,
          price: product.price,
          userId: user.id,
          userName: user.name,
          status: "Тестовый заказ",
          createdAt: Date.now()
        };

        data.orders.push(order);
        await saveData(env, data);

        return response({
          success: true,
          order
        }, 201);
      }

      // USER ORDERS
      if (
        path === "/api/orders" &&
        request.method === "GET"
      ) {
        if (!user) {
          return response({
            error: "User not authorized"
          }, 401);
        }

        return response({
          orders: data.orders.filter(
            x => x.userId === user.id
          )
        });
      }

      // ADMIN API
      if (path.startsWith("/api/admin/")) {
        if (!isAdmin(request, env)) {
          return response({
            error: "Access denied"
          }, 403);
        }

        if (
          path === "/api/admin/data" &&
          request.method === "GET"
        ) {
          return response(data);
        }

        if (
          path === "/api/admin/settings" &&
          request.method === "PUT"
        ) {
          const body = await request.json();

          data.settings = {
            ...data.settings,
            ...body
          };

          await saveData(env, data);
          return response({ success: true });
        }

        // ADD PRODUCT
        if (
          path === "/api/admin/products" &&
          request.method === "POST"
        ) {
          const body = await request.json();

          if (!body.name || !body.categoryId) {
            return response({
              error: "Name and category are required"
            }, 400);
          }

          const product = {
            id: uid().slice(0, 8),
            name: String(body.name).slice(0, 80),
            description: String(
              body.description || ""
            ).slice(0, 300),
            price: Math.max(0, Number(body.price) || 0),
            icon: String(body.icon || "✦").slice(0, 4),
            categoryId: String(body.categoryId),
            active: true
          };

          data.products.push(product);
          await saveData(env, data);

          return response({
            success: true,
            product
          }, 201);
        }

        // EDIT / DELETE PRODUCT
        if (path.startsWith("/api/admin/products/")) {
          const id = path.split("/").pop();

          const index = data.products.findIndex(
            x => x.id === id
          );

          if (index === -1) {
            return response({
              error: "Product not found"
            }, 404);
          }

          if (request.method === "DELETE") {
            data.products.splice(index, 1);
            await saveData(env, data);

            return response({ success: true });
          }

          if (request.method === "PATCH") {
            data.products[index].active =
              !data.products[index].active;

            await saveData(env, data);

            return response({
              success: true,
              product: data.products[index]
            });
          }
        }

        // ADD CATEGORY
        if (
          path === "/api/admin/categories" &&
          request.method === "POST"
        ) {
          const body = await request.json();

          if (!body.name) {
            return response({
              error: "Category name required"
            }, 400);
          }

          const category = {
            id: uid().slice(0, 8),
            name: String(body.name).slice(0, 50),
            active: true
          };

          data.categories.push(category);
          await saveData(env, data);

          return response({
            success: true,
            category
          }, 201);
        }

        // EDIT / DELETE CATEGORY
        if (path.startsWith("/api/admin/categories/")) {
          const id = path.split("/").pop();

          const index = data.categories.findIndex(
            x => x.id === id
          );

          if (index === -1) {
            return response({
              error: "Category not found"
            }, 404);
          }

          if (request.method === "DELETE") {
            data.categories.splice(index, 1);
            await saveData(env, data);

            return response({ success: true });
          }

          if (request.method === "PUT") {
            const body = await request.json();

            data.categories[index].name =
              String(body.name || data.categories[index].name)
                .slice(0, 50);

            await saveData(env, data);

            return response({
              success: true,
              category: data.categories[index]
            });
          }
        }

        return response({
          error: "Admin route not found"
        }, 404);
      }

      return response({
        error: "Route not found"
      }, 404);

    } catch (error) {
      return response({
        error: error.message || "Internal server error"
      }, 500);
    }
  }
};
