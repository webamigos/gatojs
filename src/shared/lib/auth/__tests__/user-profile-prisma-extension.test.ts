// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  UserProfileRuleError,
  userProfileExtension,
} from "../user-profile-prisma-extension";

const NAME_OF_101 = "n".repeat(101);
const NAME_ERROR = "user.name breaks the profile rules";
const IMAGE_ERROR = "user.image breaks the profile rules";

const terminalExtension = Prisma.defineExtension({
  name: "test-terminal",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args }) {
        return { reached: true, model, operation, args };
      },
    },
  },
});

const client = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: "postgresql://nobody:nobody@127.0.0.1:1/unreachable_test",
  }),
})
  .$extends(userProfileExtension)
  .$extends(terminalExtension);

describe("userProfileExtension registration", () => {
  it("registers a Prisma extension named user-profile-rules", () => {
    const baseClient = new PrismaClient({
      adapter: new PrismaPg({
        connectionString:
          "postgresql://nobody:nobody@127.0.0.1:1/unreachable_test",
      }),
    });
    let registered: unknown;
    const recordingClient = {
      _runtimeDataModel: (
        baseClient as unknown as { _runtimeDataModel: unknown }
      )._runtimeDataModel,
      $extends: (extension: unknown) => {
        registered = extension;
        return extension;
      },
    };

    (userProfileExtension as unknown as (client: unknown) => unknown)(
      recordingClient,
    );

    expect(registered).toMatchObject({ name: "user-profile-rules" });
  });
});

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

async function expectRefused(
  promise: Promise<unknown>,
  message: string,
): Promise<void> {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(UserProfileRuleError);
  expect(error).toMatchObject({ name: "UserProfileRuleError", message });
}

describe("userProfileExtension on User writes", () => {
  it("refuses update with a 101-character name", async () => {
    await expectRefused(
      client.user.update({ where: { id: "u-1" }, data: { name: NAME_OF_101 } }),
      NAME_ERROR,
    );
  });

  it("refuses update with a 101-character name in the set form", async () => {
    await expectRefused(
      client.user.update({
        where: { id: "u-1" },
        data: { name: { set: NAME_OF_101 } },
      }),
      NAME_ERROR,
    );
  });

  it("refuses updateMany with a 101-character name", async () => {
    await expectRefused(
      client.user.updateMany({ where: {}, data: { name: NAME_OF_101 } }),
      NAME_ERROR,
    );
  });

  it("refuses updateMany with a 101-character name in the set form", async () => {
    await expectRefused(
      client.user.updateMany({
        where: {},
        data: { name: { set: NAME_OF_101 } },
      }),
      NAME_ERROR,
    );
  });

  it("refuses updateManyAndReturn with a 101-character name", async () => {
    await expectRefused(
      client.user.updateManyAndReturn({
        where: {},
        data: { name: NAME_OF_101 },
      }),
      NAME_ERROR,
    );
  });

  it("refuses upsert with a bad name in create", async () => {
    await expectRefused(
      client.user.upsert({
        where: { id: "u-1" },
        create: { name: NAME_OF_101, email: "u@example.com" },
        update: {},
      }),
      NAME_ERROR,
    );
  });

  it("refuses upsert with a bad name in update", async () => {
    await expectRefused(
      client.user.upsert({
        where: { id: "u-1" },
        create: { name: "Ann", email: "u@example.com" },
        update: { name: NAME_OF_101 },
      }),
      NAME_ERROR,
    );
  });

  it("refuses create with an http image", async () => {
    await expectRefused(
      client.user.create({
        data: { name: "Ann", email: "u@example.com", image: "http://x" },
      }),
      IMAGE_ERROR,
    );
  });

  it("refuses create with a name containing a line break", async () => {
    await expectRefused(
      client.user.create({
        data: { name: "Ann\nBob", email: "u@example.com" },
      }),
      NAME_ERROR,
    );
  });

  it("refuses update with a javascript image in the set form", async () => {
    await expectRefused(
      client.user.update({
        where: { id: "u-1" },
        data: { image: { set: "javascript:alert(1)" } },
      }),
      IMAGE_ERROR,
    );
  });

  it("refuses createMany when one of two rows has a bad name", async () => {
    await expectRefused(
      client.user.createMany({
        data: [
          { name: "Ann", email: "a@example.com" },
          { name: NAME_OF_101, email: "b@example.com" },
        ],
      }),
      NAME_ERROR,
    );
  });

  it("refuses createMany with a single bad row given as an object", async () => {
    await expectRefused(
      client.user.createMany({
        data: { name: NAME_OF_101, email: "b@example.com" },
      }),
      NAME_ERROR,
    );
  });

  it("refuses createManyAndReturn when one row has a bad image", async () => {
    await expectRefused(
      client.user.createManyAndReturn({
        data: [
          { name: "Ann", email: "a@example.com" },
          { name: "Bob", email: "b@example.com", image: "ftp://x" },
        ],
      }),
      IMAGE_ERROR,
    );
  });

  it("does not put the rejected value into the error message", async () => {
    const error = await rejection(
      client.user.update({ where: { id: "u-1" }, data: { name: NAME_OF_101 } }),
    );

    expect(error).toBeInstanceOf(UserProfileRuleError);
    expect((error as Error).message).not.toContain(NAME_OF_101);
    expect((error as Error).message).not.toContain("nnnn");
  });

  it("does not put a rejected image into the error message", async () => {
    const error = await rejection(
      client.user.create({
        data: {
          name: "Ann",
          email: "u@example.com",
          image: "javascript:alert(1)",
        },
      }),
    );

    expect(error).toBeInstanceOf(UserProfileRuleError);
    expect((error as Error).message).not.toContain("javascript");
  });
});

describe("userProfileExtension lets valid and unrelated writes through unchanged", () => {
  it("passes an update that does not set name or image", async () => {
    const result = await client.user.update({
      where: { id: "u-1" },
      data: { banned: true },
    });

    expect(result).toEqual({
      reached: true,
      model: "User",
      operation: "update",
      args: { where: { id: "u-1" }, data: { banned: true } },
    });
  });

  it("passes a valid name without rewriting it", async () => {
    const result = await client.user.update({
      where: { id: "u-1" },
      data: { name: "  Anna  " },
    });

    expect(result).toEqual({
      reached: true,
      model: "User",
      operation: "update",
      args: { where: { id: "u-1" }, data: { name: "  Anna  " } },
    });
  });

  it("passes a valid name in the set form without rewriting it", async () => {
    const result = await client.user.update({
      where: { id: "u-1" },
      data: { name: { set: "Anna" } },
    });

    expect(result).toEqual({
      reached: true,
      model: "User",
      operation: "update",
      args: { where: { id: "u-1" }, data: { name: { set: "Anna" } } },
    });
  });

  it("passes a session update whose user relation key is undefined", async () => {
    const expiresAt = new Date("2031-05-06T07:08:09.000Z");

    const result = await client.session.update({
      where: { id: "s-1" },
      data: { user: undefined, expiresAt },
    });

    expect(result).toMatchObject({
      reached: true,
      model: "Session",
      operation: "update",
      args: { where: { id: "s-1" }, data: { expiresAt } },
    });
  });

  it("passes create with a 100-character name and a null image", async () => {
    const name = "a".repeat(100);

    const result = await client.user.create({
      data: { name, email: "u@example.com", image: null },
    });

    expect(result).toEqual({
      reached: true,
      model: "User",
      operation: "create",
      args: { data: { name, email: "u@example.com", image: null } },
    });
  });

  it("passes create with a valid https image", async () => {
    const result = await client.user.create({
      data: {
        name: "Ann",
        email: "u@example.com",
        image: "https://cdn.example.com/a.png",
      },
    });

    expect(result).toMatchObject({ reached: true, operation: "create" });
  });

  it("passes delete and reads of a user", async () => {
    expect(await client.user.delete({ where: { id: "u-1" } })).toMatchObject({
      reached: true,
      operation: "delete",
    });
    expect(
      await client.user.findMany({ where: { name: NAME_OF_101 } }),
    ).toMatchObject({ reached: true, operation: "findMany" });
  });

  it("does not check a long name on a model other than User", async () => {
    const name = "o".repeat(150);

    const result = await client.organization.create({
      data: { name, slug: "long" },
    });

    expect(result).toEqual({
      reached: true,
      model: "Organization",
      operation: "create",
      args: { data: { name, slug: "long" } },
    });
  });

  it("passes a session update that does not reach the user", async () => {
    const expiresAt = new Date("2031-05-06T07:08:09.000Z");

    const result = await client.session.update({
      where: { id: "s-1" },
      data: { expiresAt },
    });

    expect(result).toEqual({
      reached: true,
      model: "Session",
      operation: "update",
      args: { where: { id: "s-1" }, data: { expiresAt } },
    });
  });

  it("passes a nested user update with a valid name", async () => {
    const result = await client.session.update({
      where: { id: "s-1" },
      data: { user: { update: { name: "Anna" } } },
    });

    expect(result).toEqual({
      reached: true,
      model: "Session",
      operation: "update",
      args: {
        where: { id: "s-1" },
        data: { user: { update: { name: "Anna" } } },
      },
    });
  });

  it("passes a nested connect to an existing user", async () => {
    const result = await client.session.update({
      where: { id: "s-1" },
      data: { user: { connect: { id: "u-1" } } },
    });

    expect(result).toMatchObject({ reached: true, model: "Session" });
  });
});

describe("userProfileExtension on nested writes that reach User", () => {
  it("refuses session.update with a nested user update in the bare data form", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: { user: { update: { name: NAME_OF_101 } } },
      }),
      NAME_ERROR,
    );
  });

  it("refuses session.update with a nested user update in the where and data form", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: {
          user: {
            update: { where: { id: "u-1" }, data: { name: NAME_OF_101 } },
          },
        },
      }),
      NAME_ERROR,
    );
  });

  it("refuses session.update with a nested user update in the data-only form", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: { user: { update: { data: { name: NAME_OF_101 } } } },
      } as never),
      NAME_ERROR,
    );
  });

  it("refuses a nested set form", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: { user: { update: { name: { set: NAME_OF_101 } } } },
      }),
      NAME_ERROR,
    );
  });

  it("refuses account.create with a nested user create", async () => {
    await expectRefused(
      client.account.create({
        data: {
          accountId: "acc-1",
          providerId: "credential",
          user: { create: { name: NAME_OF_101, email: "n@example.com" } },
        },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a nested connectOrCreate with a bad name", async () => {
    await expectRefused(
      client.account.create({
        data: {
          accountId: "acc-1",
          providerId: "credential",
          user: {
            connectOrCreate: {
              where: { email: "n@example.com" },
              create: { name: NAME_OF_101, email: "n@example.com" },
            },
          },
        },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a nested upsert with a bad name in create", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: {
          user: {
            upsert: {
              create: { name: NAME_OF_101, email: "n@example.com" },
              update: {},
            },
          },
        },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a nested upsert with a bad image in update", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: {
          user: {
            upsert: {
              create: { name: "Ann", email: "n@example.com" },
              update: { image: "http://x" },
            },
          },
        },
      }),
      IMAGE_ERROR,
    );
  });

  it("refuses a nested createMany data payload", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: {
          user: {
            createMany: {
              data: [
                { name: "Ann", email: "a@example.com" },
                { name: NAME_OF_101, email: "b@example.com" },
              ],
            },
          },
        },
      } as never),
      NAME_ERROR,
    );
  });

  it("refuses a nested updateMany data payload", async () => {
    await expectRefused(
      client.session.update({
        where: { id: "s-1" },
        data: {
          user: { updateMany: { where: {}, data: { name: NAME_OF_101 } } },
        },
      } as never),
      NAME_ERROR,
    );
  });

  it("refuses a bad name two relations deep, through members of a new organization", async () => {
    await expectRefused(
      client.organization.create({
        data: {
          name: "Org B",
          slug: "org-b",
          members: {
            create: {
              role: "member",
              user: {
                create: { name: NAME_OF_101, email: "deep@example.com" },
              },
            },
          },
        },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a bad name in one of several nested member creates", async () => {
    await expectRefused(
      client.organization.update({
        where: { id: "org-a" },
        data: {
          members: {
            create: [
              {
                role: "member",
                user: { create: { name: "Ann", email: "a@example.com" } },
              },
              {
                role: "member",
                user: { create: { name: NAME_OF_101, email: "b@example.com" } },
              },
            ],
          },
        },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a bad name through the inviter relation of an invitation", async () => {
    await expectRefused(
      client.invitation.update({
        where: { id: "inv-1" },
        data: { inviter: { update: { name: NAME_OF_101 } } },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a bad name through an upsert of a member", async () => {
    await expectRefused(
      client.member.upsert({
        where: { id: "m-1" },
        create: {
          role: "member",
          organization: { connect: { id: "org-a" } },
          user: { create: { name: NAME_OF_101, email: "m@example.com" } },
        },
        update: {},
      }),
      NAME_ERROR,
    );
  });

  it("refuses a bad name in the update branch of a member upsert", async () => {
    await expectRefused(
      client.member.upsert({
        where: { id: "m-1" },
        create: {
          role: "member",
          organization: { connect: { id: "org-a" } },
          user: { connect: { id: "u-1" } },
        },
        update: { user: { update: { name: NAME_OF_101 } } },
      }),
      NAME_ERROR,
    );
  });

  it("refuses a control character in a nested user update of member.update", async () => {
    await expectRefused(
      client.member.update({
        where: { id: "m-1" },
        data: { user: { update: { name: "Ann\u0007" } } },
      }),
      NAME_ERROR,
    );
  });

  it("does not put the rejected nested value into the error message", async () => {
    const error = await rejection(
      client.session.update({
        where: { id: "s-1" },
        data: { user: { update: { name: NAME_OF_101 } } },
      }),
    );

    expect(error).toBeInstanceOf(UserProfileRuleError);
    expect((error as Error).message).not.toContain(NAME_OF_101);
  });
});
