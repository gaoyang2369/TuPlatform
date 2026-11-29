package cn.linke;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class AuthController {
    private final AuthService auth;
    private final RateLimits limits;
    private final boolean secure;
    AuthController(AuthService auth, RateLimits limits, @Value("${app.secure-cookies}") boolean secure) {
        this.auth = auth; this.limits = limits; this.secure = secure;
    }
    static String cookie(HttpServletRequest req, String name) {
        if (req.getCookies() != null) for (var c : req.getCookies()) if (name.equals(c.getName())) return c.getValue();
        return null;
    }
    private static final java.util.regex.Pattern BEARER =
        java.util.regex.Pattern.compile("Bearer ([A-Za-z0-9_-]{43})", java.util.regex.Pattern.CASE_INSENSITIVE);
    static String bearer(HttpServletRequest req) {
        String header = req.getHeader(HttpHeaders.AUTHORIZATION);
        if (header == null) return null;
        var match = BEARER.matcher(header);
        return match.matches() ? match.group(1) : null;
    }
    static String session(HttpServletRequest req) {
        String browser = cookie(req, "LK_SESSION");
        return browser != null ? browser : bearer(req);
    }
    private void cookie(HttpServletResponse res, String name, String value, Duration age) {
        res.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(name, value).httpOnly(true).secure(secure).sameSite("Lax").path("/").maxAge(age).build().toString());
    }
    private void limit(HttpServletRequest req, String action, String subject, int maximum) {
        // Remote address is resolved by the container according to the trusted proxy configuration.
        limits.check(action + ":ip", req.getRemoteAddr(), Math.max(20, maximum * 4));
        Account actor = auth.sessionAccount(session(req), false);
        if (actor != null) limits.check(action + ":user", actor.id().toString(), maximum);
        if (subject != null) limits.check(action + ":subject", subject.toLowerCase(java.util.Locale.ROOT), maximum);
    }
    @GetMapping("/auth/csrf") Map<String, String> csrf(CsrfToken token) { return Map.of("token", token.getToken(), "headerName", token.getHeaderName()); }
    @PostMapping("/auth/register") @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    Map<String, Object> register(@RequestBody RegisterBody body, HttpServletRequest req, HttpServletResponse res) {
        limit(req, "register", body.email(), 5);
        Registration r = auth.register(body);
        if (SecurityConfig.nativeRegistrationRequest(req))
            return Map.of("registrationFlowId", r.registrationFlowId(), "registrationContext", r.context(),
                "emailVerificationRequired", true, "mailAccepted", r.mailAccepted());
        cookie(res, "LK_REGISTRATION", r.context(), Duration.ofDays(7));
        return Map.of("registrationFlowId", r.registrationFlowId(), "emailVerificationRequired", true, "mailAccepted", r.mailAccepted());
    }
    @PostMapping("/auth/email-verification/inspect") Map<String, Object> inspect(@RequestBody TokenBody body, HttpServletRequest req) {
        limit(req, "verify-inspect", body.token(), 40); return auth.inspect(body.token(), cookie(req, "LK_REGISTRATION"));
    }
    @PostMapping("/auth/email-verification/confirm") Map<String, Object> verify(@RequestBody VerifyBody body, HttpServletRequest req, HttpServletResponse res) {
        limit(req, "verify", body.token(), 10); auth.verify(body, cookie(req, "LK_REGISTRATION"));
        cookie(res, "LK_REGISTRATION", "", Duration.ZERO); return Map.of("verified", true, "loginRequired", true);
    }
    @PostMapping("/auth/email-verification/resend") Map<String, Object> resend(@RequestBody ResendBody body, HttpServletRequest req) {
        return resendVerification(body.registrationFlowId(), cookie(req, "LK_REGISTRATION"), req);
    }
    record MiniResendBody(String registrationFlowId, String registrationContext) {}
    @PostMapping("/auth/resend-verification") Map<String, Object> miniResend(@RequestBody MiniResendBody body, HttpServletRequest req) {
        return resendVerification(body.registrationFlowId(), body.registrationContext(), req);
    }
    private Map<String, Object> resendVerification(String flowId, String context, HttpServletRequest req) {
        limit(req, "resend", flowId, 3);
        return Map.of("accepted", auth.resend(flowId, context));
    }
    @PostMapping("/auth/login") Me login(@RequestBody LoginBody body, HttpServletRequest req, HttpServletResponse res) {
        limit(req, "login", body.account(), 10); LoginResult r = auth.login(body);
        auth.logout(session(req)); // Replacing an existing browser session does not leave it active.
        cookie(res, "LK_SESSION", r.session(), Duration.ofDays(7)); return r.me();
    }
    @PostMapping("/auth/logout") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    void logout(HttpServletRequest req, HttpServletResponse res) { auth.logout(session(req)); cookie(res, "LK_SESSION", "", Duration.ZERO); }
    record MiniLogin(String sessionToken, Me account) {}
    @PostMapping("/auth/miniprogram/login")
    MiniLogin miniLogin(@RequestBody LoginBody body, HttpServletRequest req) {
        limit(req, "login", body.account(), 10);
        LoginResult result = auth.login(body);
        return new MiniLogin(result.session(), result.me());
    }
    @PostMapping("/auth/miniprogram/logout") @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    void miniLogout(HttpServletRequest req) {
        if (cookie(req, "LK_SESSION") != null)
            throw new ApiError(400, "BEARER_REQUIRED", "请使用小程序会话退出");
        String token = bearer(req);
        auth.current(token, false);
        auth.logout(token);
    }
    @PostMapping("/auth/forgot-password") @ResponseStatus(org.springframework.http.HttpStatus.ACCEPTED)
    Map<String, Object> forgot(@RequestBody ForgotBody body, HttpServletRequest req) {
        limit(req, "forgot", body.email(), 3); auth.forgot(body.email()); return Map.of("accepted", true);
    }
    @PostMapping("/auth/reset-password") Map<String, Object> reset(@RequestBody ResetBody body, HttpServletRequest req, HttpServletResponse res) {
        limit(req, "reset", body.token(), 10); auth.reset(body);
        cookie(res, "LK_SESSION", "", Duration.ZERO); return Map.of("reset", true, "loginRequired", true);
    }
    @GetMapping("/me") Me me(HttpServletRequest req) { return auth.me(auth.current(session(req), false)); }
    @PutMapping("/me/business-identity") Me identity(@RequestBody IdentityBody body, HttpServletRequest req) { return auth.identity(session(req), body); }
}
