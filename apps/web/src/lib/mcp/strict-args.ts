/**
 * A tool refuses an argument it does not know. zod strips unknown keys, so a misspelled one was dropped, the
 * rest was written and the reply read as done. `registerAllTools` puts every tool's schema through here.
 */
import { z } from "@/lib/zod"

/**
 * `schema` with its objects strict, through optional, nullable, default and array. An object inside anything else (union, pipe, record,
 * tuple, lazy) comes back unchanged: no tool has one, and the listing test fails if one is added. An object that is strict already, with
 * its own message, is left as it is. `at` is what the refusal names: the tool, or the argument that holds the object.
 */
function strict(tool: string, writes: boolean, schema: z.core.$ZodType, at = tool): z.core.$ZodType {
  const inner = (s: z.core.$ZodType, name = at) => strict(tool, writes, s, name)
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault) {
    return schema.clone({ ...schema.def, innerType: inner(schema.def.innerType) } as never, { parent: true })
  }
  if (schema instanceof z.ZodArray) return schema.clone({ ...schema.def, element: inner(schema.def.element, `an item of ${at}`) }, { parent: true })
  if (!(schema instanceof z.ZodObject)) return schema

  const { catchall, error: own } = schema.def
  const isStrict = catchall instanceof z.ZodNever
  if (catchall && !isStrict) throw new Error(`${tool}: a loose object would take arguments the tool does not know`)
  if (isStrict && own) return schema

  const names = Object.keys(schema.shape)
  const takes = names.length ? `It takes ${names.join(", ")}.` : "It takes no arguments."
  return schema.clone(
    {
      ...schema.def,
      shape: Object.fromEntries(Object.entries(schema.shape).map(([key, value]) => [key, inner(value as z.core.$ZodType, key)])),
      catchall: z.never(),
      error: (issue: z.core.$ZodRawIssue) =>
        issue.code === "unrecognized_keys"
          ? `${at} takes no ${issue.keys.join(", ")}${writes ? ": nothing was written" : ""}. ${takes}`
          : own?.(issue as never),
    },
    // Keeps the description: zod looks it up through the parent.
    { parent: true },
  )
}

/** A tool's input schema, made strict as far as `strict` reaches. Anything but a plain object throws: no tool is skipped in silence. */
export function strictInput<T>(tool: string, schema: T, writes: boolean): T {
  if (!(schema instanceof z.ZodObject)) throw new Error(`${tool}: inputSchema must be a z.object, to refuse unknown arguments`)
  return strict(tool, writes, schema) as T
}

/** The server with every registered tool's input made strict. `writes` names the tools that write. */
export function strictTools<S extends { registerTool: (name: string, ...rest: never[]) => unknown }>(
  server: S,
  writes: ReadonlySet<string>,
): S {
  return new Proxy(server, {
    get(target, key) {
      if (key === "registerTool") {
        const register = target.registerTool.bind(target) as (name: string, config: object, handler: unknown) => unknown
        return (name: string, config: { inputSchema?: unknown }, handler: unknown) =>
          register(name, { ...config, inputSchema: strictInput(name, config.inputSchema, writes.has(name)) }, handler)
      }
      const value = Reflect.get(target, key, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
}
