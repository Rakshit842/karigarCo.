import { Schema, SchemaDefinition, SchemaOptions } from 'mongoose';

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Schema factory used by every model so API output stays consistent:
 *  - `_id` is exposed as a string `id` (the frontend was built against `id`)
 *  - `__v` is hidden, virtuals (populated relations) are included in JSON
 *  - secrets (`passwordHash`, tokens) never leave the server even if selected
 */
export function makeSchema(def: SchemaDefinition, options: SchemaOptions = {}) {
  return new Schema(def, {
    timestamps: true,
    versionKey: false,
    ...options,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.passwordHash;
        delete ret.emailVerifyToken;
        delete ret.passwordResetToken;
        delete ret.passwordResetExpiry;
        return ret;
      },
    },
    toObject: { virtuals: true },
  });
}

/** Sub-document schema: no timestamps by default, keeps its own `_id` (exposed as `id`). */
export const makeSubSchema = (def: SchemaDefinition, options: SchemaOptions = {}) =>
  makeSchema(def, { timestamps: false, ...options });

export const ref = (model: string, extra: Record<string, unknown> = {}) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  ...extra,
});
