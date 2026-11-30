/**
 * @acurexpress/ui/auth: leaf sign-in components shared by the patient and partner sites
 * (docs/specs/partner-t5-screens.md §6). Strings live under the `authUi` namespace; each site gives
 * its own error wording through AuthErrorTextProvider. Orchestrators stay in each app.
 */
export { EmailStep } from "./email-step";
export { GoogleButton } from "./google-button";
export { OtpStep } from "./otp-step";
export {
  AuthErrorTextProvider,
  ErrorNotice,
  SubmitButton,
  inputClass,
  type ErrorKey,
} from "./panel-ui";
export { PhoneStep } from "./phone-step";
export { StepUpStep, type StepUpOptions } from "./step-up-step";
export { TurnstileWidget, isCaptchaEnabled } from "./turnstile-widget";
