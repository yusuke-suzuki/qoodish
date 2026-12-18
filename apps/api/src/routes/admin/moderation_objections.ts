import type { ModerationObjection } from '@qoodish/api-contract';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  requireStaffPermission,
  type StaffEnv
} from '../../middleware/require-staff-permission.ts';
import {
  pendingObjections,
  recordObjection
} from '../../moderation-objections.ts';
import { present } from '../../routing.ts';
import { withoutCarriageReturns } from '../../text.ts';
import { jsonBody } from '../../validation.ts';

const objectionBody = z.object({
  decision_id: z.union(
    [
      z.int().positive(),
      z
        .string()
        .regex(/^#?[1-9]\d*$/)
        .transform((value) => Number(value.replace('#', '')))
        .pipe(z.int().positive())
    ],
    { error: 'objection_decision_number_invalid' }
  ),
  details: z
    .string({ error: 'report_details_required' })
    .overwrite(withoutCarriageReturns)
    .refine(present, { error: 'report_details_required' })
});

const app = new Hono<StaffEnv>();

app.get('/', requireStaffPermission('read_reports'), async (c) =>
  c.json<ModerationObjection[]>(await pendingObjections(c.get('db')))
);

app.post(
  '/',
  requireStaffPermission('decide_reports'),
  jsonBody(objectionBody),
  async (c) => {
    const body = c.req.valid('json');

    return c.json<ModerationObjection>(
      await recordObjection(c.get('db'), c.get('staffMember'), {
        decisionId: body.decision_id,
        details: body.details
      }),
      201
    );
  }
);

export default app;
