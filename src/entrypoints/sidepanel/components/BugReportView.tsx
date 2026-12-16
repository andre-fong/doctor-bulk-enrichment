import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, Loader2, Send } from 'lucide-react';
import { motion } from 'motion/react';
import { browser } from 'wxt/browser';
import {
  BUG_REPORT_CONSENT_DENIED_MESSAGE,
  ensureBugReportConsent,
  isFirefoxExtensionPage,
  submitBugReport,
  validateBugReportInput,
  type BugReportValidationErrors,
} from '../../../lib/bug-report/client';
import {
  BUG_REPORT_MAX_DESCRIPTION,
  MAX_RECENT_ERRORS,
} from '../../../lib/config/bug-report';

interface BugReportViewProps {
  initialUrl: string;
  recentErrors: string[];
  onBack: () => void;
}

export function BugReportView({ initialUrl, recentErrors, onBack }: BugReportViewProps) {
  const [url, setUrl] = useState(initialUrl);
  const [description, setDescription] = useState('');
  const [website, setWebsite] = useState('');
  const [fieldErrors, setFieldErrors] = useState<BugReportValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<{ issueUrl?: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const validation = validateBugReportInput({ url, description });
    if (validation.url || validation.description) {
      setFieldErrors(validation);
      setSubmitError(null);
      return;
    }

    setFieldErrors({});
    setSubmitError(null);

    // Firefox: request optional data collection consent. This call must happen
    // before any await so it still counts as part of the user's click.
    const consentPromise = ensureBugReportConsent(
      (browser as unknown as { permissions?: Parameters<typeof ensureBugReportConsent>[0] })
        .permissions,
      isFirefoxExtensionPage()
    );

    setSubmitting(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const consented = await consentPromise;
      if (!consented) {
        if (mountedRef.current) setSubmitError(BUG_REPORT_CONSENT_DENIED_MESSAGE);
        return;
      }

      const result = await submitBugReport(
        {
          url: url.trim(),
          description: description.trim(),
          extensionVersion: browser.runtime.getManifest().version,
          userAgent: navigator.userAgent,
          recentErrors: recentErrors.slice(-MAX_RECENT_ERRORS),
          website,
        },
        controller.signal
      );

      if (!mountedRef.current) return;
      setSubmitted({ issueUrl: result.issueUrl });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || !mountedRef.current) {
        return;
      }
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Something went wrong while submitting your report. Please try again.'
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  if (submitted !== null) {
    return (
      <motion.div
        initial={{ opacity: 0, x: 18 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
        className="flex-1 flex flex-col justify-between gap-gutter-lg"
      >
        <header className="flex items-center gap-gutter-md">
          <button
            type="button"
            data-testid="bug-report-back-btn"
            onClick={onBack}
            aria-label="Back"
            className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant hover:border-light-primary/60 hover:text-light-primary transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="font-headline text-title-lg text-light-on-surface leading-tight">
              Report a Bug
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Bug report submitted
            </p>
          </div>
        </header>

        <main
          data-testid="bug-report-success"
          className="flex-1 flex flex-col items-center justify-center text-center gap-gutter-md px-gutter-sm"
        >
          <span
            className="w-14 h-14 rounded-full bg-light-secondary-container text-light-primary flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <Check className="w-7 h-7" strokeWidth={2.4} />
          </span>

          <div className="flex flex-col gap-gutter-xs max-w-[300px]">
            <h2 className="font-headline text-headline-md text-light-on-surface">
              Thanks for the report!
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
              Your bug report has been submitted. We&apos;ll look into it soon.
            </p>
          </div>

          {submitted.issueUrl && (
            <a
              href={submitted.issueUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="bug-report-issue-link"
              className="inline-flex items-center gap-1 font-label text-body-sm text-light-outline hover:text-light-primary hover:underline transition-colors"
            >
              <span>View on GitHub</span>
              <ExternalLink className="w-[13px] h-[13px]" aria-hidden="true" />
            </a>
          )}
        </main>

        <footer className="pt-gutter-sm">
          <motion.button
            type="button"
            data-testid="bug-report-done-btn"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            onClick={onBack}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded-full bg-gradient-to-r from-[#065A4B] via-[#076453] to-[#0B7763] text-light-on-primary font-label text-label-lg shadow-[0_10px_22px_-10px_rgba(7,100,83,0.48)] hover:from-[#076453] hover:to-[#118670] transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer"
          >
            <span>Back</span>
          </motion.button>
        </footer>
      </motion.div>
    );
  }

  const trimmedDescriptionLength = description.trim().length;
  const isDescriptionTooLong = trimmedDescriptionLength > BUG_REPORT_MAX_DESCRIPTION;

  return (
    <motion.form
      onSubmit={handleSubmit}
      noValidate
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
      className="flex-1 flex flex-col justify-between gap-gutter-lg relative"
    >
      <header className="flex items-center gap-gutter-md">
        <button
          type="button"
          data-testid="bug-report-back-btn"
          disabled={submitting}
          onClick={onBack}
          aria-label="Back"
          className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant hover:border-light-primary/60 hover:text-light-primary disabled:opacity-50 transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="font-headline text-title-lg text-light-on-surface leading-tight">
            Report a Bug
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Share what went wrong so we can fix it
          </p>
        </div>
      </header>

      <input
        type="text"
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        data-testid="bug-report-honeypot"
        style={{
          position: 'absolute',
          left: '-9999px',
          width: '1px',
          height: '1px',
          opacity: 0,
          pointerEvents: 'none',
        }}
      />

      <main className="flex-1 flex flex-col gap-gutter-md">
        <article className="rounded-lg bg-light-surface-container-lowest/95 border border-light-outline-variant/80 p-gutter-lg flex flex-col gap-gutter-md shadow-[0_6px_20px_-10px_rgba(7,100,83,0.12)]">
          <div className="flex flex-col gap-gutter-xs">
            <label
              htmlFor="bug-report-url"
              className="font-label text-label-md text-light-on-surface"
            >
              Page URL
            </label>
            <input
              id="bug-report-url"
              data-testid="bug-report-url"
              type="url"
              disabled={submitting}
              placeholder="https://example.com/directory"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (fieldErrors.url) {
                  setFieldErrors((prev) => ({ ...prev, url: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.url)}
              aria-describedby={fieldErrors.url ? 'bug-report-url-error' : undefined}
              className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-sm font-mono text-mono-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none disabled:opacity-60"
            />
            {fieldErrors.url && (
              <p
                id="bug-report-url-error"
                data-testid="bug-report-url-error"
                className="font-body text-body-sm text-light-error"
              >
                {fieldErrors.url}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <div className="flex items-center justify-between gap-gutter-sm">
              <label
                htmlFor="bug-report-description"
                className="font-label text-label-md text-light-on-surface"
              >
                Description / Steps to Reproduce
              </label>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  isDescriptionTooLong ? 'text-light-error' : 'text-light-outline'
                }`}
              >
                {trimmedDescriptionLength} / {BUG_REPORT_MAX_DESCRIPTION}
              </span>
            </div>
            <textarea
              id="bug-report-description"
              data-testid="bug-report-description"
              required
              rows={5}
              disabled={submitting}
              placeholder="What went wrong? Include any steps to reproduce."
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (fieldErrors.description) {
                  setFieldErrors((prev) => ({ ...prev, description: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={fieldErrors.description ? 'bug-report-description-error' : undefined}
              className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none resize-y disabled:opacity-60"
            />
            {fieldErrors.description && (
              <p
                id="bug-report-description-error"
                data-testid="bug-report-description-error"
                className="font-body text-body-sm text-light-error"
              >
                {fieldErrors.description}
              </p>
            )}
          </div>

          {recentErrors.length > 0 && (
            <details
              data-testid="bug-report-errors-details"
              className="rounded-md bg-light-surface-container-low border border-light-outline-variant/70 px-gutter-md py-gutter-sm"
            >
              <summary className="cursor-pointer font-body text-body-sm text-light-on-surface-variant">
                {recentErrors.length} recent extension error{' '}
                {recentErrors.length === 1 ? 'log' : 'logs'} will be included
              </summary>
              <pre
                data-testid="bug-report-errors-preview"
                className="mt-gutter-sm max-h-36 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-light-on-surface-variant"
              >
                {recentErrors.join('\n')}
              </pre>
            </details>
          )}

          <p className="font-body text-label-sm text-light-outline">
            Please avoid sensitive or personal info — reports are posted to GitHub.
          </p>

          {submitError && (
            <div
              role="alert"
              data-testid="bug-report-error"
              className="rounded-md bg-light-error-container border border-light-error/30 p-gutter-md font-body text-body-sm text-light-on-error-container"
            >
              {submitError}
            </div>
          )}
        </article>
      </main>

      <footer className="pt-gutter-sm">
        <motion.button
          type="submit"
          data-testid="bug-report-submit-btn"
          disabled={submitting}
          whileHover={submitting ? undefined : { y: -1 }}
          whileTap={submitting ? undefined : { scale: 0.98 }}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded-full bg-gradient-to-r from-[#065A4B] via-[#076453] to-[#0B7763] text-light-on-primary font-label text-label-lg shadow-[0_10px_22px_-10px_rgba(7,100,83,0.48)] hover:from-[#076453] hover:to-[#118670] disabled:opacity-65 disabled:cursor-not-allowed transition-all duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
              <span>Sending...</span>
            </>
          ) : (
            <>
              <Send className="w-[17px] h-[17px]" aria-hidden="true" />
              <span>Submit Report</span>
            </>
          )}
        </motion.button>
      </footer>
    </motion.form>
  );
}
