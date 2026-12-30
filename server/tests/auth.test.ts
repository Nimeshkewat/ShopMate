import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app";
import User from "../src/modules/user/userModel";
import bcrypt from "bcryptjs";

//* Registration test
describe("POST /api/v1/auth/register", () => {
  const user = {
    username: "example_dev",
    email: "example@gmail.com",
    password: "password@123",
    acceptedTerms: true,
  };

  it("creates a user with hashed password and return 201", async () => {
    const res = await request(app).post("/api/v1/auth/register").send(user);

    expect(res.status).toBe(201);
    const saved = await User.findOne({ email: user.email }).select("+password");
    expect(saved?.password).not.toBe(user.password);
  });

  it("rejects duplicate emails", async () => {
    await User.create(user);
    const res = await request(app).post("/api/v1/auth/register").send(user);
    expect(res.status).toBe(404);
  });
});

//* Login test
describe("POST /api/v1/auth/login", () => {
  const rawPassword = "password@123";
  const userEmail = "example@gmail.com";

  beforeEach(async () => {
    const hashedPassword = await bcrypt.hash(rawPassword, 10);
    await User.create({
      username: "example_dev",
      email: userEmail,
      password: hashedPassword,
      acceptedTerms: true,
    });
  });

  it("logs in with valid credentials, sets auth cookies, and saves refresh token hash", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: userEmail, password: rawPassword });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      success: true,
      message: "Logged In Successfully",
    });

    const cookies = res.headers["set-cookie"] as unknown as string[];
    expect(cookies).toBeDefined();
    expect(cookies.some((c) => c.startsWith("accessToken="))).toBe(true);
    expect(cookies.some((c) => c.startsWith("refreshToken="))).toBe(true);

    const updatedUser = await User.findOne({ email: userEmail }).select(
      "+refreshTokenHash +refreshTokenExpiresAt"
    );
    expect(updatedUser?.refreshTokenHash).toBeDefined();
    expect(updatedUser?.refreshTokenExpiresAt).toBeInstanceOf(Date);
  });

  it("returns 400 when email does not exist", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "wrong@example.com", password: rawPassword });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/incorrect username or password/i);
  });

  it("returns 400 when password is incorrect", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: userEmail, password: "WrongPassword!" });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/incorrect username or password/i);
  });
});

//* Logout test
describe("POST /api/v1/auth/logout", () => {
  it("logs out users", async () => {
    const res = await request(app).post("/api/v1/auth/logout");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: "Logged Out Successfully",
    });
    const cookie = res.header["set-cookies"] as unknown as string[];
    expect(cookie).toBeUndefined();
  });
});

//* Refresh endpoint test
describe("POST /api/v1/auth/refresh", () => {
  it("refreshes access and refresh cookies and rotates the stored refresh hash", async () => {
    const email = "refresh@example.com";
    const password = "password@123";
    await User.create({
      username: "refresh_user",
      email,
      password: await bcrypt.hash(password, 10),
      acceptedTerms: true,
    });

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password })
      .expect(201);

    const cookies = loginRes.headers["set-cookie"] as unknown as string[];
    const refreshCookie = cookies
      .find((cookie) => cookie.startsWith("refreshToken="))
      ?.split(";")[0];
    expect(refreshCookie).toBeDefined();

    const before = await User.findOne({ email }).select("+refreshTokenHash");
    expect(before?.refreshTokenHash).toBeDefined();

    const res = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", refreshCookie!)
      .send()
      .expect(200);

    expect(res.body).toEqual({
      success: true,
      message: "Token refreshed",
    });
    expect(res.headers["set-cookie"]).toBeDefined();

    const after = await User.findOne({ email }).select("+refreshTokenHash");
    expect(after?.refreshTokenHash).toBeDefined();
    expect(after?.refreshTokenHash).not.toBe(before?.refreshTokenHash);
  });

  it("rejects refresh requests without a refresh cookie", async () => {
    const res = await request(app).post("/api/v1/auth/refresh").send();

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/refresh token is required/i);
  });
});
