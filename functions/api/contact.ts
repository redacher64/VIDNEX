import { type FormPagesContext, handleFormSubmission } from '../_lib/forms.ts';
import { optionsResponse } from '../_lib/normalize.ts';

export const onRequestOptions = async (
  context?: { request?: Request }
): Promise<Response> => {
  return optionsResponse(context?.request);
};

export const onRequestPost = async (context: FormPagesContext): Promise<Response> => {
  return handleFormSubmission('contact', context);
};
