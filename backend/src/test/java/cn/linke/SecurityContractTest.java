package cn.linke;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = {AuthController.class, ProfileController.class, MatchController.class, MatchLifecycleController.class, ContactController.class, RequestDraftController.class}, properties = {"app.secure-cookies=false"},
    excludeAutoConfiguration = org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration.class)
@Import({SecurityConfig.class, AccountContextConfig.class})
class SecurityContractTest {
    @Autowired MockMvc mvc;
    @MockitoBean AuthService auth;
    @MockitoBean ProfileService profiles;
    @MockitoBean MatchService matches;
    @MockitoBean Analytics analytics;
    @MockitoBean ContactService contacts;
    @MockitoBean RateLimits limits;
    @MockitoBean RequestDraftService drafts;
    // Spring Security's csrf() test helper replaces the cached filter's repository.
    // Bootstrap must inspect the real cookie repository, regardless of test order.
    @org.springframework.test.annotation.DirtiesContext(methodMode=org.springframework.test.annotation.DirtiesContext.MethodMode.BEFORE_METHOD)
    @Test void csrfBootstrapIsReadableAndNeverCached() throws Exception {
        mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk())
            .andExpect(header().doesNotExist("X-Powered-By")).andExpect(header().string("X-Content-Type-Options","nosniff"))
            .andExpect(jsonPath("$.token").isString()).andExpect(jsonPath("$.headerName").value("X-XSRF-TOKEN"))
            .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
            .andExpect(header().string("Set-Cookie", org.hamcrest.Matchers.containsString("HttpOnly")));
    }
    @Test void intentQuotaUsesAuthenticatedAccountAndConnectionAddress() throws Exception {
        UUID id=UUID.randomUUID();
        when(auth.current(null,false)).thenReturn(new Account(id,"demo","demo@example.invalid","hash",true,"REQUESTER",false,null,null,0,null));
        doThrow(new ApiError(429,"RATE_LIMITED","操作较频繁，请15分钟后再试")).when(limits).actor("intent","127.0.0.1",id,20);
        mvc.perform(post("/api/v1/matches").with(csrf()).header("X-Forwarded-For","192.0.2.1")
            .header("X-Account-Id",id).contentType("application/json").content("{}"))
            .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After","900"))
            .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        verifyNoInteractions(matches);
    }
    @Test void productionOriginsAreExactHttpsOrigins() {
        for (var value : java.util.List.of("http://pilot.example","https://*.example","https://u@pilot.example",
                "https://pilot.example/path","https://pilot.example?q=1","https://pilot.example/#fragment"))
            org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,()->SecurityConfig.origin(value,true));
        org.junit.jupiter.api.Assertions.assertEquals("https://pilot.example",SecurityConfig.origin("https://pilot.example",true));
    }
    @Test void csrfIsRequiredEvenForLogin() throws Exception {
        mvc.perform(post("/api/v1/auth/login").contentType("application/json").content("{\"account\":\"demo\",\"password\":\"secret\"}"))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
        verifyNoInteractions(auth);
    }
    @Test void miniLoginExemptionIsLimitedToTheNativeLoginRequest() throws Exception {
        mvc.perform(post("/api/v1/auth/miniprogram/login"))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
        mvc.perform(post("/api/v1/auth/login").header("X-Client-Type", "miniprogram")
            .header("Authorization", "Bearer " + "a".repeat(43)))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
        mvc.perform(post("/api/v1/matches").header("Authorization", "Bearer "))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
        verifyNoInteractions(auth);
    }

    @Test void nativeRegistrationAndRecoveryRequireExactAnonymousPost() throws Exception {
        var flow = UUID.randomUUID();
        when(auth.register(any())).thenReturn(new Registration(flow, "proof", true));
        when(auth.resend(flow.toString(), "proof")).thenReturn(true);
        for (String path : java.util.List.of("register","resend-verification","forgot-password")) {
            String url = "/api/v1/auth/" + path;
            mvc.perform(post(url).header("X-Client-Type","miniprogram")
                .cookie(new jakarta.servlet.http.Cookie("LK_SESSION","")).contentType("application/json").content("{}"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
            mvc.perform(post(url)).andExpect(status().isForbidden());
            mvc.perform(post(url).header("X-Client-Type","miniprogram").cookie(new jakarta.servlet.http.Cookie("LK_REGISTRATION","proof")))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
            mvc.perform(put(url).header("X-Client-Type","miniprogram")).andExpect(status().isForbidden());
        }
        mvc.perform(post("/api/v1/auth/register").header("X-Client-Type","miniprogram")
            .contentType("application/json").content("{}")).andExpect(status().isCreated())
            .andExpect(jsonPath("$.registrationContext").value("proof")).andExpect(cookie().doesNotExist("LK_REGISTRATION"));
        mvc.perform(post("/api/v1/auth/resend-verification").header("X-Client-Type","miniprogram")
            .contentType("application/json").content("{\"registrationFlowId\":\""+flow+"\",\"registrationContext\":\"proof\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true));
        mvc.perform(post("/api/v1/auth/forgot-password").header("X-Client-Type","miniprogram")
            .contentType("application/json").content("{\"email\":\"demo@example.invalid\"}")).andExpect(status().isAccepted());
        mvc.perform(post("/api/v1/auth/register").with(csrf()).contentType("application/json").content("{}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.registrationContext").doesNotExist())
            .andExpect(cookie().httpOnly("LK_REGISTRATION", true));
    }

    @Test void cookieWinsWhenBothCredentialsArePresent() throws Exception {
        String browser = "b".repeat(43);
        when(auth.current(browser, false)).thenThrow(new ApiError(401, "LOGIN_REQUIRED", "请重新登录"));
        mvc.perform(get("/api/v1/me").cookie(new jakarta.servlet.http.Cookie("LK_SESSION", browser))
            .header("Authorization", "Bearer " + "a".repeat(43))).andExpect(status().isUnauthorized());
        verify(auth).current(browser, false);
    }
    @Test void profileDoesNotAllowAnonymousReading() throws Exception {
        when(auth.current(isNull(), eq(false))).thenThrow(new ApiError(401, "LOGIN_REQUIRED", "请先登录"));
        mvc.perform(get("/api/v1/me/profile")).andExpect(status().isUnauthorized());
        verifyNoInteractions(profiles);
    }
    @Test void switchedAccountCannotReceiveAnotherAccountsPendingForm() throws Exception {
        UUID current = UUID.randomUUID();
        when(auth.current(isNull(), eq(false))).thenReturn(new Account(current, "demo", "private@example.com", "hash", true, "REQUESTER", false, UUID.randomUUID(), "context", 0, null));
        mvc.perform(patch("/api/v1/me/profile").with(csrf()).header("X-Account-Id", UUID.randomUUID().toString())
            .contentType("application/json").content("{\"expectedVersion\":0,\"displayName\":\"甲\"}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSION_CHANGED"));
        verifyNoInteractions(profiles);
    }
    @Test void emailLinkGetCannotConfirmOrReset() throws Exception {
        mvc.perform(get("/api/v1/auth/email-verification/confirm")).andExpect(status().isMethodNotAllowed());
        mvc.perform(get("/api/v1/auth/reset-password")).andExpect(status().isMethodNotAllowed());
        verifyNoInteractions(auth);
    }
    @Test void matchStartAndResponseRequireCsrfAndCurrentAccountEvenAtRootPath() throws Exception {
        UUID current=UUID.randomUUID();
        doReturn(new Account(current,"demo","private@example.com","hash",true,"TUTOR",false,UUID.randomUUID(),"context",0, null)).when(auth).current(isNull(),eq(false));
        mvc.perform(post("/api/v1/matches").contentType("application/json").content("{}"))
            .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
        mvc.perform(post("/api/v1/matches").with(csrf()).contentType("application/json").content("{}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSION_CHANGED"));
        mvc.perform(post("/api/v1/matches/"+UUID.randomUUID()+"/accept").with(csrf()).header("X-Account-Id",UUID.randomUUID().toString()).contentType("application/json").content("{}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSION_CHANGED"));
        for (String prefix : new String[]{"/api", "/api/v1"}) {
            String path = prefix + "/matches/" + UUID.randomUUID() + "/request-cooperation";
            mvc.perform(post(path).contentType("application/json").content("{}"))
                .andExpect(status().isForbidden());
            mvc.perform(post(path).with(csrf()).contentType("application/json").content("{}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSION_CHANGED"));
        }
        verifyNoInteractions(matches);
    }
    @Test void teacherDiscoveryAndMatchDetailsRejectAnonymousAndSwitchedAccount() throws Exception {
        when(auth.current(isNull(),eq(false))).thenThrow(new ApiError(401,"LOGIN_REQUIRED","请先登录"));
        mvc.perform(get("/api/v1/teachers")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/matches/"+UUID.randomUUID())).andExpect(status().isUnauthorized());
        verifyNoInteractions(profiles,matches);
    }
    @Test void transportErrorsDoNotExposeDatabaseOrMailDetails() throws Exception {
        when(profiles.options()).thenThrow(new IllegalStateException("password=secret SQL internal"));
        mvc.perform(get("/api/v1/profile-options")).andExpect(status().isServiceUnavailable())
            .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"))
            .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("secret"))));
    }
    @Test void privateContactsAndConsentRequireSessionAccountAndCsrf() throws Exception {
        when(auth.current(isNull(),eq(false))).thenThrow(new ApiError(401,"LOGIN_REQUIRED","请先登录"));
        mvc.perform(get("/api/v1/me/contacts")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/matches/"+UUID.randomUUID()+"/contact-consent")).andExpect(status().isUnauthorized());
        UUID current=UUID.randomUUID();
        doReturn(new Account(current,"demo","private@example.com","hash",true,"TUTOR",false,UUID.randomUUID(),"context",0, null)).when(auth).current(isNull(),eq(false));
        for(String method:java.util.List.of("PUT","DELETE")){
            String path="/api/v1/matches/"+UUID.randomUUID()+"/contact-consent";
            mvc.perform(request(org.springframework.http.HttpMethod.valueOf(method),path).contentType("application/json").content("{}"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
            mvc.perform(request(org.springframework.http.HttpMethod.valueOf(method),path).with(csrf()).header("X-Account-Id",UUID.randomUUID().toString()).contentType("application/json").content("{}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSION_CHANGED"));
        }
        mvc.perform(put("/api/v1/me/contacts").with(csrf()).contentType("application/json").content("{}"))
            .andExpect(status().isConflict());
        verifyNoInteractions(contacts);
    }
    @Test void draftDeletionRequiresCsrfAndCurrentAccountBeforeCallingService() throws Exception {
        UUID actor=UUID.randomUUID(),draft=UUID.randomUUID();
        doReturn(new Account(actor,"demo","private@example.com","hash",true,"REQUESTER",false,UUID.randomUUID(),"context",0, null)).when(auth).current(isNull(),eq(false));
        String endpoint="/api/v1/requests/"+draft;
        mvc.perform(delete(endpoint).contentType("application/json").content("{\"expectedVersion\":3}"))
            .andExpect(status().isForbidden());
        mvc.perform(delete(endpoint).with(csrf()).header("X-Account-Id",UUID.randomUUID().toString()).contentType("application/json").content("{\"expectedVersion\":3}"))
            .andExpect(status().isConflict());
        verifyNoInteractions(drafts);
        mvc.perform(delete(endpoint).with(csrf()).header("X-Account-Id",actor.toString()).contentType("application/json").content("{\"expectedVersion\":3}"))
            .andExpect(status().isNoContent());
        verify(drafts).delete(isNull(),eq(draft),eq(new VersionBody(3L)));
    }
}
