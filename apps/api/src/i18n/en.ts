export const en = {
  error_400: 'Invalid parameter specified.',
  error_401: 'Authentication has failed.',
  error_403: 'Operation not allowed.',
  error_404: 'Resource not found.',
  error_409: 'A conflict has occurred for the requested resource.',
  error_412: 'The resource has changed since it was last read.',
  error_422: 'The request is invalid or malformed.',
  error_429: 'Too many requests. Please try again later.',
  error_500: 'The request has failed due to some unknown error.',
  error_separator: ' ',
  text_invisible_characters:
    'The text contains characters that cannot be used.',

  user_name_required: 'Name is required.',
  user_name_exceed: 'Name is too long. (Max: 50)',
  user_biography_exceed: 'Biography is too long. (Max: 160)',
  image_not_owned: 'The image was not uploaded by you.',
  web_push_invalid: 'Notification settings must be on or off.',

  duplicate_map_name: 'Map name is duplicated.',
  map_name_required: 'Map name is required.',
  map_name_exceed: 'Map name is too long. (Max: 30)',
  map_description_required: 'Please enter a description of the map.',
  map_description_exceed: 'Description of the map is too long. (Max: 200)',
  map_author_not_specified: 'Please specify the author of the map.',
  map_images_exceed: 'Only one image can be attached to a map.',

  pin_name_required: 'Pin name is required.',
  pin_name_exceed: 'Pin name is too long. (Max: 100)',
  pin_location_required: 'Please choose where the pin is.',
  pin_has_notes: 'This pin still has notes, so it cannot be deleted.',
  pin_images_exceed: 'Up to 4 images can be attached to a pin.',
  pin_property_options_invalid:
    'Some of the tags chosen cannot be used on this pin.',

  like_blocked_interaction:
    'You cannot like a post by an account you have blocked or that has blocked you.',

  comment_blocked_interaction:
    'You cannot comment on a post by an account you have blocked or that has blocked you.',
  comment_required: 'Comment is required.',
  comment_exceeded: 'Comment is too long. (Max: 500)',
  invalid_uri: 'Invalid URI.',
  images_per_report_reached_limit:
    'The limit of images per report has been reached.',

  coauthor_already_author: 'The author cannot be a coauthor.',
  duplicate_coauthor: 'The user is already a coauthor.',
  bookmark_map_not_public: 'Only public maps can be bookmarked.',
  bookmark_map_editable:
    'The author and coauthors cannot bookmark a map they can edit.',
  duplicate_bookmark: 'The map is already bookmarked.',
  bookmark_blocked_interaction:
    'You cannot bookmark a map by an account you have blocked or that has blocked you.',
  invitation_invitee_already_author:
    'The author cannot be invited as a coauthor.',
  invitation_blocked_interaction:
    "You cannot invite an account as a coauthor when you or the map's author has blocked it or been blocked by it.",
  duplicate_pending_invitation:
    'A pending invitation already exists for this user.',

  duplicate_unfinished_journey:
    'An unfinished journey already exists on this map.',
  journey_already_started: 'The journey has already started.',
  journey_not_started: 'The journey has not started yet.',
  journey_already_finished: 'The journey has already finished.',
  journey_not_in_progress: 'The journey is not in progress.',
  journey_encoded_path_exceed: 'The journey path is too large.',
  journey_path_time_invalid: 'The time the path was recorded is not valid.',
  journey_period_invalid: 'The journey must start before it finishes.',
  journey_period_in_future: 'The journey cannot finish in the future.',
  duplicate_milestone: 'The pin is already added as a milestone.',
  pin_not_on_journey_map: 'The pin does not belong to the map of the journey.',
  tracked_checkin_pin_fixed:
    'The pin of an automatic checkin cannot be changed.',
  images_per_checkin_reached_limit:
    'The limit of images per checkin has been reached.',
  checkin_note_exceeded: 'The note is too long. (Max: 2000)',
  checkin_request_key_invalid: 'The checkin request key is not a valid UUID.',
  checkin_request_key_reused:
    'The checkin request key has already been used for another place.',
  checkin_time_invalid: 'The checkin time is not a valid time.',
  checkin_arrival_invalid: 'The arrival time is not a valid time.',
  checkin_arrival_with_time:
    'An automatic checkin takes its arrival time, not a checkin time.',
  checkin_time_outside_journey_period:
    'The checkin time is outside the journey period.',

  chapter_title_required: 'Chapter title is required.',
  chapter_title_exceed: 'Chapter title is too long. (Max: 100)',
  chapter_content_invalid: 'Chapter content is not a valid document.',
  chapter_content_exceed: 'Chapter content is too large.',
  chapter_map_features_invalid:
    'Chapter map features are not a valid GeoJSON FeatureCollection.',
  chapter_map_features_exceed: 'Chapter map features are too large.',
  chapter_status_invalid: 'Status is not included in the list',
  chapter_images_exceed: 'Only one image can be attached to a chapter.',
  chapter_map_not_specified: 'The map of the chapter is not specified.',
  chapter_journey_mismatch:
    'The journey does not belong to the author or the map of the chapter.',
  duplicate_chapter_for_journey:
    'A chapter has already been created for this journey.',

  pin_property_name_required: 'Tag group name is required.',
  pin_property_name_exceed: 'Tag group name is too long. (Max: 30)',
  pin_property_option_name_required: 'Tag name is required.',
  pin_property_option_name_exceed: 'Tag name is too long. (Max: 16)',
  pin_property_icon_invalid: 'Tag group icon is invalid.',
  pin_property_color_invalid: 'Tag group color is invalid.',
  pin_property_option_icon_invalid: 'Tag icon is invalid.',

  journal_title_required: 'Journal title is required.',
  journal_title_exceed: 'Journal title is too long. (Max: 50)',
  journal_description_exceed: 'Journal description is too long. (Max: 200)',
  journal_bookmark_own: 'The author cannot bookmark their own journal.',
  duplicate_journal_bookmark: 'The journal is already bookmarked.',
  journal_bookmark_blocked_interaction:
    'You cannot bookmark the journal of an account you have blocked or that has blocked you.',

  block_self: 'Account is your own and cannot be blocked.',
  mute_self: 'Account is your own and cannot be muted.',

  report_type_not_supported: 'This content cannot be reported.',
  report_category_invalid: 'Reason for reporting must be selected.',
  report_details_required: 'Details must be filled in.',
  report_details_exceed: 'Details must be 2000 characters or fewer.',
  report_own_content:
    'Reporter is the author and cannot report their own post.',
  duplicate_pending_report:
    'Target has already been reported by you. You can report it again once the review is complete.',

  report_category_spam: 'Spam or advertising',
  report_category_harassment: 'Harassment or bullying',
  report_category_hate: 'Hate speech or discrimination',
  report_category_sexual: 'Sexual content',
  report_category_violence: 'Violent or graphic content',
  report_category_illegal: 'Illegal activity or content',
  report_category_privacy: 'Privacy violation or defamation',
  report_category_copyright: 'Copyright or trademark infringement',
  report_category_impersonation: 'Impersonation',
  report_category_other: 'Something else',

  moderation_outcome_kept:
    'We did not find that the reported content violates our Terms of Service, so we did not remove it or take any other measure.',
  moderation_outcome_removed:
    'We found that the reported content violates our Terms of Service and removed it.',
  moderation_outcome_unavailable:
    'The reported content had already been deleted when we reviewed it.',

  decision_outcome_invalid: 'Outcome must be selected.',
  decision_reason_required: 'Reason must be filled in.',
  decision_target_gone:
    'Target is gone. Choose "Close because the content is gone" instead.',
  decision_target_present:
    'Target is still there. Choose "Keep the content" or "Remove the content" instead.',
  decision_objection_changed:
    'The objection to this content has changed since you opened the report. Reload the report and decide again with it in view.',
  decision_type_unremovable:
    'Target type is an account or a journal, which cannot be removed. Choose "Keep the content" instead.',

  objection_decision_superseded:
    'A later decision on this content has replaced this one. Check the latest decision on the content before recording the objection.',
  objection_decision_number_invalid:
    'Decision number must be the number the removal mail gives, such as #31.',
  objection_decision_not_objectable:
    'This decision did not remove content in answer to a report, so it cannot be objected to. Check the decision number.',
  objection_already_decided:
    'This decision answered an objection to the same content, and an objection is decided only once.',
  objection_already_pending:
    'An objection to this decision has already been recorded. Answer it by recording a decision on its report.',

  staff_email_required: 'Email must be filled in.',
  staff_email_invalid: 'Email is not a valid email address.',
  staff_self_change:
    'Operator is the staff member being changed. Ask another administrator to remove your roles or revoke you.'
};

export type Messages = typeof en;

export type MessageKey = keyof Messages;
