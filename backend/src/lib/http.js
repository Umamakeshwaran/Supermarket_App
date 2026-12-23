const { z } = require('zod');

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Parse req.body (or another source) with a zod schema, throwing a 400 with readable messages. */
function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join('.');
    throw new HttpError(400, field ? `${field}: ${issue.message}` : issue.message, result.error.issues);
  }
  return result.data;
}

function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'The file must be under 5 MB' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

const bool = z.union([z.boolean(), z.literal('true'), z.literal('false'), z.literal(1), z.literal(0)])
  .transform((v) => v === true || v === 'true' || v === 1);

module.exports = { HttpError, parse, errorHandler, z, bool };
