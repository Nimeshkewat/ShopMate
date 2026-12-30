import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../src/app";
import User from "../src/modules/user/userModel";
import Product from "../src/modules/product/productModel";
import Cart from "../src/modules/cart/cartModel";
import Shipping from "../src/modules/shipping/shippingModel";
import Order from "../src/modules/order/orderModel";
import Payment from "../src/modules/payment/paymentModel";
import bcrypt from "bcryptjs";

const createUser = async (overrides: Record<string, unknown> = {}) => {
  return User.create({
    username: "shopper",
    email: "shopper@example.com",
    password: await bcrypt.hash("password@123", 10),
    acceptedTerms: true,
    ...overrides,
  });
};

const login = async (agent: ReturnType<typeof request.agent>) => {
  await agent
    .post("/api/v1/auth/login")
    .send({ email: "shopper@example.com", password: "password@123" })
    .expect(201);
};

describe("Public product browsing", () => {
  it("filters products and returns their details", async () => {
    const seller = await createUser({
      username: "seller",
      email: "seller@example.com",
      role: "seller",
    });
    await Product.create([
      {
        sellerId: seller._id,
        name: "Gaming Laptop",
        description: "Fast laptop",
        price: 1000,
        category: "Electronics",
        stock: 8,
        rating: 4,
        images: [{ public_id: "laptop", url: "laptop.jpg" }],
      },
      {
        sellerId: seller._id,
        name: "Cotton Shirt",
        description: "Casual shirt",
        price: 40,
        category: "Fashion",
        stock: 2,
        rating: 3,
        images: [{ public_id: "shirt", url: "shirt.jpg" }],
      },
    ]);

    const filtered = await request(app)
      .get("/api/v1/products")
      .query({
        category: "Electronics",
        availability: "in",
        page: 1,
        limit: 10,
      })
      .expect(200);

    expect(filtered.body.products).toHaveLength(1);
    expect(filtered.body.products[0].name).toBe("Gaming Laptop");

    const detail = await request(app)
      .get(`/api/v1/products/${filtered.body.products[0]._id}`)
      .expect(200);
    expect(detail.body.product.price).toBe(1000);
  });
});

describe("Authenticated cart", () => {
  it("requires authentication before adding a cart item", async () => {
    const res = await request(app)
      .post("/api/v1/cart/507f1f77bcf86cd799439011")
      .send({ quantity: 1 });

    expect(res.status).toBe(401);
  });

  it("adds items and rejects quantities above available stock", async () => {
    const user = await createUser();
    const seller = await createUser({
      username: "cart-seller",
      email: "cart-seller@example.com",
      role: "seller",
    });
    const product = await Product.create({
      sellerId: seller._id,
      name: "Headphones",
      description: "Wireless headphones",
      price: 300,
      category: "Electronics",
      stock: 3,
      images: [{ public_id: "headphones", url: "headphones.jpg" }],
    });
    const agent = request.agent(app);
    await login(agent);

    await agent
      .post(`/api/v1/cart/${product._id}`)
      .send({ quantity: 2 })
      .expect(201);

    const cart = await Cart.findOne({ userId: user._id });
    expect(cart?.items).toHaveLength(1);
    expect(cart?.items[0].quantity).toBe(2);

    const overStock = await agent
      .post(`/api/v1/cart/${product._id}`)
      .send({ quantity: 2 });
    expect(overStock.status).toBe(400);
    expect(overStock.body.message).toMatch(/total exceeds available stock/i);
  });
});

describe("Checkout and cancellation", () => {
  it("places a COD order atomically and restores stock when cancelled", async () => {
    const user = await createUser();
    const seller = await createUser({
      username: "order-seller",
      email: "order-seller@example.com",
      role: "seller",
    });
    const product = await Product.create({
      sellerId: seller._id,
      name: "Mechanical Keyboard",
      description: "Typing keyboard",
      price: 600,
      category: "Electronics",
      stock: 5,
      images: [{ public_id: "keyboard", url: "keyboard.jpg" }],
    });
    const shipping = await Shipping.create({
      userId: user._id,
      fullname: "Shopper",
      state: "Karnataka",
      city: "Bengaluru",
      country: "India",
      address: "123 Test Street",
      pincode: "560001",
      phone: "9876543210",
    });
    await Cart.create({
      userId: user._id,
      items: [{ productId: product._id, price: product.price, quantity: 2 }],
    });

    const agent = request.agent(app);
    await login(agent);

    const placed = await agent
      .post("/api/v1/orders")
      .send({
        shippingInfoId: shipping._id.toString(),
        paymentType: "CashOnDelivery",
      })
      .expect(201);

    expect(placed.body.order.price).toBe(1200);
    expect(placed.body.order.tax).toBe(216);
    expect(placed.body.order.shippingPrice).toBe(0);
    expect(placed.body.order.totalPrice).toBe(1416);

    const updatedProduct = await Product.findById(product._id);
    expect(updatedProduct?.stock).toBe(3);
    expect(await Cart.findOne({ userId: user._id })).toBeNull();
    expect(
      await Payment.findOne({ orderId: placed.body.order._id })
    ).not.toBeNull();

    await agent
      .patch(`/api/v1/orders/${placed.body.order._id}/cancel`)
      .send()
      .expect(200);

    const cancelled = await Order.findById(placed.body.order._id);
    expect(cancelled?.orderStatus).toBe("Cancelled");
    expect((await Product.findById(product._id))?.stock).toBe(5);
  });
});
