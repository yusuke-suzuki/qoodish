import { type Problem, problemType } from '@qoodish/api-contract';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { type Locale, type MessageKey, translate } from './i18n/index.ts';

export type ErrorTitle =
  | 'BadRequest'
  | 'Unauthorized'
  | 'Forbidden'
  | 'NotFound'
  | 'Conflict'
  | 'PreconditionFailed'
  | 'TooManyRequests'
  | 'UnprocessableContent'
  | 'InternalServerError';

const DEFAULT_MESSAGE_KEYS: Record<ErrorTitle, MessageKey> = {
  BadRequest: 'error_400',
  Unauthorized: 'error_401',
  Forbidden: 'error_403',
  NotFound: 'error_404',
  Conflict: 'error_409',
  PreconditionFailed: 'error_412',
  TooManyRequests: 'error_429',
  UnprocessableContent: 'error_422',
  InternalServerError: 'error_500'
};

const STATE_CONFLICTS: ReadonlySet<MessageKey> = new Set<MessageKey>([
  'objection_already_decided',
  'objection_already_pending',
  'objection_decision_not_objectable',
  'objection_decision_superseded',
  'decision_objection_changed',
  'decision_target_gone',
  'decision_target_present',
  'duplicate_bookmark',
  'duplicate_chapter_for_journey',
  'duplicate_coauthor',
  'duplicate_journal_bookmark',
  'duplicate_map_name',
  'duplicate_milestone',
  'duplicate_pending_invitation',
  'duplicate_pending_report',
  'duplicate_unfinished_journey',
  'invitation_invitee_already_author',
  'journey_already_finished',
  'journey_not_started',
  'pin_has_notes',
  'tracked_checkin_pin_fixed'
]);

const STATUS_PHRASES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  407: 'Proxy Authentication Required',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  411: 'Length Required',
  412: 'Precondition Failed',
  413: 'Content Too Large',
  414: 'URI Too Long',
  415: 'Unsupported Media Type',
  416: 'Range Not Satisfiable',
  417: 'Expectation Failed',
  421: 'Misdirected Request',
  422: 'Unprocessable Content',
  423: 'Locked',
  424: 'Failed Dependency',
  425: 'Too Early',
  426: 'Upgrade Required',
  428: 'Precondition Required',
  429: 'Too Many Requests',
  431: 'Request Header Fields Too Large',
  451: 'Unavailable For Legal Reasons',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  505: 'HTTP Version Not Supported',
  506: 'Variant Also Negotiates',
  507: 'Insufficient Storage',
  508: 'Loop Detected',
  511: 'Network Authentication Required'
};

export function statusProblem(status: number, detail: string): Problem {
  return {
    title:
      STATUS_PHRASES[status] ??
      (status < 500 ? 'Client Error' : 'Server Error'),
    status,
    detail
  };
}

const STATUSES: Record<ErrorTitle, ContentfulStatusCode> = {
  BadRequest: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  PreconditionFailed: 412,
  TooManyRequests: 429,
  UnprocessableContent: 422,
  InternalServerError: 500
};

export class ApiError extends HTTPException {
  readonly title: ErrorTitle;
  readonly detail?: string;
  readonly messageKeys: readonly MessageKey[];

  constructor(
    title: ErrorTitle,
    detail?: string,
    messageKeys: readonly MessageKey[] = []
  ) {
    super(STATUSES[title], {
      message: detail ?? [title, ...messageKeys].join(' ')
    });
    this.name = 'ApiError';
    this.title = title;
    this.detail = detail;
    this.messageKeys = messageKeys;
  }

  static fromStatus(status: number): ApiError | undefined {
    const title = (Object.keys(STATUSES) as ErrorTitle[]).find(
      (candidate) => STATUSES[candidate] === status
    );

    return title ? new ApiError(title) : undefined;
  }

  static refused(messageKeys: readonly MessageKey[]): ApiError {
    const title =
      messageKeys.length > 0 &&
      messageKeys.every((key) => STATE_CONFLICTS.has(key))
        ? 'Conflict'
        : 'UnprocessableContent';

    return new ApiError(title, undefined, messageKeys);
  }

  body(locale: Locale): Problem {
    const [primary] = this.messageKeys;
    const detail = this.detail ?? this.translatedDetail(locale);

    if (!primary) {
      return statusProblem(this.status, detail);
    }

    return {
      type: problemType(primary),
      title: translate(locale, primary),
      status: this.status,
      detail
    };
  }

  private translatedDetail(locale: Locale): string {
    if (this.messageKeys.length === 0) {
      return translate(locale, DEFAULT_MESSAGE_KEYS[this.title]);
    }

    return this.messageKeys
      .map((key) => translate(locale, key))
      .join(translate(locale, 'error_separator'));
  }
}
