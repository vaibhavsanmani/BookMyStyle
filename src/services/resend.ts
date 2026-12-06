/**
 * Resend Email Integration for BookMyStyle
 * Sends email verifications, OTPs, and booking confirmations via Resend API.
 */

export type SendEmailParams = {
  to: string;
  subject: string;
  html: string;
};

export const resendService = {
  /**
   * Send transactional email or verification code via Resend
   */
  async sendEmail({ to, subject, html }: SendEmailParams): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      const apiKey = process.env.EXPO_PUBLIC_RESEND_API_KEY;
      if (!apiKey) {
        if (__DEV__) {
          console.log('Resend note: EXPO_PUBLIC_RESEND_API_KEY not set in .env');
        }
        return { success: false, error: 'Resend API key is not configured.' };
      }

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'BookMyStyle <onboarding@resend.dev>', // Replace with your verified domain in production
          to: [to],
          subject,
          html,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        return { success: false, error: data?.message || 'Failed to send email via Resend' };
      }

      return { success: true, data };
    } catch (err: any) {
      if (__DEV__) {
        console.log('Resend send failure:', err);
      }
      return { success: false, error: err?.message || 'Network error sending email' };
    }
  },

  /**
   * Send 6-digit OTP verification email template
   */
  async sendOtpEmail(to: string, otpCode: string): Promise<{ success: boolean; error?: string }> {
    const html = `
      <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #eaeaea; borderRadius: 16px;">
        <h2 style="color: #BD003D; margin-bottom: 8px;">BookMyStyle Verification Code</h2>
        <p style="color: #444; font-size: 15px; line-height: 22px;">Use the verification code below to verify your email address for BookMyStyle:</p>
        <div style="background-color: #FCE0E6; padding: 18px; text-align: center; border-radius: 12px; margin: 20px 0;">
          <span style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #BD003D;">${otpCode}</span>
        </div>
        <p style="color: #888; font-size: 12px;">This code will expire in 10 minutes. If you did not request this, please ignore this email.</p>
      </div>
    `;
    return this.sendEmail({ to, subject: `${otpCode} is your BookMyStyle verification code`, html });
  },
};
