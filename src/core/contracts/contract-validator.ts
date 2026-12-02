import Ajv from "ajv";
import addFormats from "ajv-formats";

export function contractValidator(name: string, schema: object) {
  // Decimal steps such as 1.9 / 0.05 are inexact in binary floating point.
  const validator = new Ajv({ strict: true, multipleOfPrecision: 10 });
  addFormats(validator);
  validator.addSchema(
    Object.fromEntries(
      Object.entries(schema).filter(([key]) => !key.startsWith("x-")),
    ),
    name,
  );
  return validator;
}
