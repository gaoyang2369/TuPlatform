package cn.linke;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Opt-in PostgreSQL checks. Never runs with the normal application's DB_URL. SMTP is mocked. */
@EnabledIfEnvironmentVariable(named = "RUN_DATABASE_TESTS", matches = "true")
@SpringBootTest(properties = {"app.teacher-categories=DRAWING", "app.secure-cookies=false"})
@org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
class AccountDatabaseTest {
    @Autowired org.springframework.test.web.servlet.MockMvc mvc;

    @Test void miniSessionIsBoundToAccountAndRevokedIndependently() throws Exception {
        var browser = user("REQUESTER");
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var credentials = new LoginBody(auth.current(browser.session(), false).account(), password);
        var response = mvc.perform(post("/api/v1/auth/miniprogram/login")
            .header("X-Client-Type", "miniprogram").contentType("application/json")
            .content(mapper.writeValueAsBytes(credentials)))
            .andExpect(status().isOk()).andExpect(header().doesNotExist("Set-Cookie"))
            .andExpect(jsonPath("$.account.id").value(browser.id().toString())).andReturn().getResponse();
        String bearer = "Bearer " + mapper.readTree(response.getContentAsByteArray()).get("sessionToken").asText();
        for (String path : List.of("/api/v1/me", "/api/v1/me/matches"))
            mvc.perform(get(path).header("Authorization", bearer)).andExpect(status().isOk());
        mvc.perform(get("/api/v1/me/matches").header("Authorization", bearer).header("X-Account-Id", UUID.randomUUID()))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SESSION_CHANGED"));
        var cookie = new jakarta.servlet.http.Cookie("LK_SESSION", browser.session());
        for (String path : List.of("/api/v1/auth/miniprogram/logout", "/api/v1/auth/miniprogram/login", "/api/v1/auth/logout"))
            mvc.perform(post(path).cookie(cookie).header("Authorization", bearer).header("X-Client-Type", "miniprogram"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("CSRF_INVALID"));
        mvc.perform(post("/api/v1/auth/miniprogram/logout").header("Authorization", bearer)).andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/me").header("Authorization", bearer)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/me").cookie(cookie)).andExpect(status().isOk());
    }
    @Autowired RequestDraftService drafts;
    @Test void putAndPatchShareVersionAndOwnershipChecks() throws Exception {
        var owner = user("REQUESTER");
        var outsider = user("REQUESTER");
        var tutor = user("TUTOR");
        var draft = drafts.create(owner.session(), UUID.randomUUID().toString());
        String draftPath = "/api/v1/requests/" + draft.id() + "/draft";
        for (String path : List.of(draftPath, "/api/v1/me/profile")) {
            boolean editingDraft = path.equals(draftPath);
            String body = editingDraft ? """
                {"expectedVersion":0,"fields":{"title":"合成需求"}}
                """ : """
                {"expectedVersion":0,"displayName":"合成称呼"}
                """;
            mvc.perform(put(path).header("Authorization", "Bearer " + owner.session()).header("X-Account-Id", owner.id()).contentType("application/json").content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath(editingDraft ? "$.fields.title" : "$.displayName").value(editingDraft ? "合成需求" : "合成称呼"));
            for (var method : List.of(org.springframework.http.HttpMethod.PUT, org.springframework.http.HttpMethod.PATCH)) {
                mvc.perform(request(method, path).header("Authorization", "Bearer " + owner.session()).header("X-Account-Id", owner.id()).contentType("application/json").content(body))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("VERSION_CONFLICT"));
                mvc.perform(request(method, path).header("Authorization", "Bearer " + tutor.session()).header("X-Account-Id", tutor.id()).contentType("application/json").content(body))
                    .andExpect(status().isForbidden());
                if (editingDraft)
                    mvc.perform(request(method, path).header("Authorization", "Bearer " + outsider.session()).header("X-Account-Id", outsider.id()).contentType("application/json").content(body))
                        .andExpect(status().isNotFound());
            }
        }
    }
    @DynamicPropertySource static void database(DynamicPropertyRegistry properties) {
        String url = System.getenv("TEST_DB_URL");
        if (url == null || !url.matches("jdbc:postgresql://[^/]+/[A-Za-z0-9_]+_test(?:\\?.*)?"))
            throw new IllegalStateException("TEST_DB_URL must explicitly name a dedicated PostgreSQL database ending in _test");
        for (String name : List.of("TEST_DB_USERNAME", "TEST_DB_PASSWORD"))
            if (System.getenv(name) == null) throw new IllegalStateException(name + " is required");
        properties.add("spring.datasource.url", () -> url);
        properties.add("spring.datasource.username", () -> System.getenv("TEST_DB_USERNAME"));
        properties.add("spring.datasource.password", () -> System.getenv("TEST_DB_PASSWORD"));
    }
    @Autowired RateLimits limits;
    @Test void actorLimitsApplyIndependentlyAcrossAddressesAndAccounts() {
        String scope="test-"+UUID.randomUUID();
        var first=UUID.randomUUID();
        String ip="192.0.2.10", secondIp="192.0.2.11";
        var subjects=new ArrayList<String>();
        try {
            limits.actor(scope,ip,first,1);
            subjects.add(scope+":user:"+first);
            assertEquals(429,assertThrows(ApiError.class,()->limits.actor(scope,secondIp,first,1)).status);
            for (int i=1;i<10;i++) {
                var next=UUID.randomUUID();
                subjects.add(scope+":user:"+next);
                limits.actor(scope,ip,next,1);
            }
            assertEquals(429,assertThrows(ApiError.class,()->limits.actor(scope,ip,UUID.randomUUID(),1)).status);
        } finally {
            subjects.add(scope+":ip:"+ip);
            subjects.add(scope+":ip:"+secondIp);
            var digest=new Secrets();
            for(String subject:subjects) db.update("DELETE FROM auth_rate_limits WHERE bucket_key=?",digest.digest(subject));
        }
    }
    @Test void registrationRequiresSeparatePolicyConsent() {
        assertEquals(422,assertThrows(ApiError.class,()->auth.register(new RegisterBody("policytest","Synthetic2026","policy@example.invalid",true,null))).status);
    }
    @Autowired AuthService auth;
    @Autowired NotificationService notifications;
    @Autowired ProfileService profiles;
    @Autowired JdbcTemplate db;
    @Autowired PlatformTransactionManager transactionManager;
    @MockitoBean MailGateway mail;
    private final List<UUID> created = new ArrayList<>();
    private String verificationToken;
    private String resetToken;
    private final String password = "合成测试密码 only-test 123";
    record User(UUID id, String session) {}
    @BeforeEach void captureMail() {
        when(mail.send(anyString(), anyString(), eq(false))).thenAnswer(call -> { verificationToken = call.getArgument(1); return true; });
        when(mail.enabled()).thenReturn(true);
        doAnswer(call -> { resetToken = call.getArgument(1); return null; }).when(mail).resetAfterCommit(anyString(), anyString());
    }
    @AfterEach void cleanup() { for (UUID id : created) db.update("DELETE FROM accounts WHERE id=?", id); }
    private User user(String identity) {
        String account = "test_" + UUID.randomUUID().toString().replace("-", "").substring(0, 11);
        Registration registration = auth.register(new RegisterBody(account, password, account + "@example.invalid", true,true));
        UUID id = db.queryForObject("SELECT id FROM accounts WHERE registration_flow_id=?", UUID.class, registration.registrationFlowId());
        created.add(id);
        auth.verify(new VerifyBody(verificationToken, null), registration.context());
        LoginResult login = auth.login(new LoginBody(account, password));
        if (identity != null) auth.identity(login.session(), new IdentityBody(identity));
        return new User(id, login.session());
    }
    @Autowired ResumeService resumes;

    @Test void nativeResendRequiresOriginalRegistrationProofAndRecoveryUsesEmail() throws Exception {
        String name = "mini_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String email = name + "@example.invalid";
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        var registration = mvc.perform(post("/api/v1/auth/register").header("X-Client-Type","miniprogram")
            .contentType("application/json").content(mapper.writeValueAsBytes(new RegisterBody(name,password,email,true,true))))
            .andExpect(status().isCreated()).andReturn().getResponse();
        var receipt = mapper.readTree(registration.getContentAsByteArray());
        String flow = receipt.path("registrationFlowId").asText();
        created.add(db.queryForObject("SELECT id FROM accounts WHERE registration_flow_id=?", UUID.class, UUID.fromString(flow)));
        String proof = receipt.path("registrationContext").asText();
        for (String value : List.of("", "a".repeat(43), proof)) {
            var result = mvc.perform(post("/api/v1/auth/resend-verification").header("X-Client-Type","miniprogram")
                .contentType("application/json").content(mapper.writeValueAsBytes(new AuthController.MiniResendBody(flow,value))));
            if (value.equals(proof)) result.andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true));
            else result.andExpect(status().isUnprocessableEntity()).andExpect(jsonPath("$.code").value("REGISTRATION_CONTEXT_INVALID"));
        }
        assertEquals(true,auth.inspect(verificationToken,null).get("requiresRegistrationPassword"));
        auth.verify(new VerifyBody(verificationToken,password),null);
        mvc.perform(post("/api/v1/auth/forgot-password").header("X-Client-Type","miniprogram")
            .contentType("application/json").content(mapper.writeValueAsBytes(new ForgotBody(email))))
            .andExpect(status().isAccepted());
        assertNotNull(resetToken);
    }

    @Test void proofsRemainPrivateAcrossRejectionResubmissionAndApproval(@TempDir Path directory) throws Exception {
        var tutor = user("TUTOR");
        var parent = user("REQUESTER");
        var reviewer = user(null);
        db.update("UPDATE accounts SET operator_granted=true WHERE id IN (?,?)", reviewer.id(), tutor.id());
        var service = new VerificationService(auth, db, directory.toString(), notifications);
        var tx = new TransactionTemplate(transactionManager);
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(12, 8, BufferedImage.TYPE_INT_RGB), "png", bytes);
        var file = new MockMultipartFile("file", "../../private.png", "image/png", bytes.toByteArray());
        var rollback = tx.execute(s -> {
            var item = service.submit(tutor.session(), "student_id", file, true);
            s.setRollbackOnly();
            return item.id();
        });
        assertFalse(Files.exists(directory.resolve(rollback + ".png")));
        assertThrows(ApiError.class, () -> service.submit(parent.session(), "student_id", file, true));
        assertEquals(422, assertThrows(ApiError.class, () -> service.submit(tutor.session(), "student_id", file, false)).status);
        var item = tx.execute(s -> service.submit(tutor.session(), "student_id", file, true));
        assertEquals(409, assertThrows(ApiError.class, () -> service.submit(tutor.session(), "student_id", file, true)).status);
        assertEquals(401, assertThrows(ApiError.class, () -> service.proof(null, item.id())).status);
        assertEquals(404, assertThrows(ApiError.class, () -> service.proof(parent.session(), item.id())).status);
        assertArrayEquals(bytes.toByteArray(), service.proof(tutor.session(), item.id()).bytes());
        assertArrayEquals(bytes.toByteArray(), service.proof(reviewer.session(), item.id()).bytes());
        var reject = new VerificationService.Decision("rejected", "请保留院校名称");
        assertEquals(403, assertThrows(ApiError.class, () -> service.queue(parent.session(), "pending")).status);
        assertEquals(403, assertThrows(ApiError.class, () -> service.review(parent.session(), item.id(), reject)).status);
        assertEquals(409, assertThrows(ApiError.class, () -> service.review(tutor.session(), item.id(), reject)).status);
        assertEquals(422, assertThrows(ApiError.class, () -> service.review(reviewer.session(), item.id(),
            new VerificationService.Decision("rejected", " "))).status);
        service.review(reviewer.session(), item.id(), reject);
        assertEquals(reject.reject_reason(), service.mine(tutor.session()).getFirst().reject_reason());
        var retry = tx.execute(s -> service.submit(tutor.session(), "student_id", file, true));
        var approve = new VerificationService.Decision("approved", null);
        assertFalse((boolean) profiles.get(tutor.session()).teacher().get("is_school_verified"));
        assertNotNull(service.review(reviewer.session(), retry.id(), approve).reviewed_at());
        assertTrue((boolean) profiles.get(tutor.session()).teacher().get("is_school_verified"));
        assertFalse((boolean) profiles.get(tutor.session()).teacher().get("is_skill_verified"));
        assertEquals(409, assertThrows(ApiError.class, () -> service.review(reviewer.session(), retry.id(), reject)).status);
        assertTrue(service.queue(reviewer.session(), "approved").stream().anyMatch(row -> row.id().equals(retry.id())));
        assertEquals(List.of(retry.id()), service.mine(tutor.session()).stream().map(VerificationService.Entry::id).toList());
        assertTrue(db.queryForObject("SELECT content FROM notifications WHERE user_id=? AND event_id=?",String.class,tutor.id(),item.id()).contains(reject.reject_reason()));
        assertEquals("本校学籍已核验徽章已点亮。",db.queryForObject("SELECT content FROM notifications WHERE user_id=? AND event_id=?",String.class,tutor.id(),retry.id()));
        assertThrows(ApiError.class, () -> service.requestDeletion(reviewer.session(), item.id()));
        tx.executeWithoutResult(s -> { service.requestDeletion(reviewer.session(), retry.id()); s.setRollbackOnly(); });
        assertTrue(service.mine(tutor.session()).getFirst().proof_available());
        tx.executeWithoutResult(s -> service.requestDeletion(reviewer.session(), retry.id()));
        assertEquals(404, assertThrows(ApiError.class, () -> service.proof(reviewer.session(), retry.id())).status);
        tx.executeWithoutResult(s -> service.purgeProofs());
        assertFalse(Files.exists(directory.resolve(retry.id() + ".png")));
        assertFalse(service.mine(tutor.session()).getFirst().proof_available());
        assertTrue((boolean)profiles.get(tutor.session()).teacher().get("is_school_verified"));
        assertEquals(1, db.queryForObject("SELECT count(*) FROM admin_logs WHERE target_id=? AND action_type='delete-proof'",Integer.class,retry.id()));
        var skill = tx.execute(s -> service.submit(tutor.session(),"skill_cert",file,false));
        service.review(reviewer.session(),skill.id(),approve);
        assertEquals("技能证书已核验徽章已点亮。",db.queryForObject("SELECT content FROM notifications WHERE user_id=? AND event_id=?",String.class,tutor.id(),skill.id()));
    }

    @Autowired ModerationService moderation;

    @Test void frozenAccountCannotLogInAndOldSessionsStayRevokedAfterUnfreeze() {
        var tutor = user("TUTOR");
        var admin = user(null);
        db.update("UPDATE accounts SET operator_granted=true WHERE id=?", admin.id());
        var login = new LoginBody(auth.current(tutor.session(),false).account(),password);
        moderation.userAction(admin.session(), tutor.id(), "freeze", "合成风控");
        assertEquals("ACCOUNT_FROZEN", assertThrows(ApiError.class, () -> auth.login(login)).code);
        assertThrows(ApiError.class, () -> profiles.get(tutor.session()));
        moderation.userAction(admin.session(), tutor.id(), "unfreeze", "合成复核");
        assertThrows(ApiError.class, () -> auth.current(tutor.session(), false));
        assertEquals(tutor.id(), auth.login(login).me().id());
        assertEquals(2, db.queryForObject("SELECT count(*) FROM admin_logs WHERE admin_id=? AND target_id=?",Integer.class,admin.id(),tutor.id()));
    }

    @Test void resumeAccessTracksVisibilityReplacementDeletionAndVersion() throws Exception {
        var tutor = user("TUTOR");
        var requester = user("REQUESTER");
        var otherTutor = user("TUTOR");
        byte[] bytes;
        try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument(); var out = new ByteArrayOutputStream()) {
            pdf.addPage(new org.apache.pdfbox.pdmodel.PDPage());
            pdf.save(out);
            bytes = out.toByteArray();
        }
        var file = new MockMultipartFile("file", "水彩简历.PDF", "application/pdf", bytes);
        assertEquals(403, assertThrows(ApiError.class, () -> resumes.upload(requester.session(), null, file)).status);
        for (var invalid : List.of(
                new MockMultipartFile("file", "notes.txt", "application/pdf", bytes),
                new MockMultipartFile("file", "fake.pdf", "application/pdf", "%PDF-broken".getBytes()),
                new MockMultipartFile("file", "oversize.pdf", "application/pdf", new byte[5242881]))) {
            assertThrows(ApiError.class, () -> resumes.upload(tutor.session(), 0L, invalid));
        }
        var original = resumes.upload(tutor.session(), 0L, file);
        UUID fileId = UUID.fromString(original.resumePdfUrl().substring("/api/v1/resumes/".length()).replace(".pdf", ""));
        assertArrayEquals(bytes, resumes.read(tutor.session(), fileId).content());
        assertEquals(404, assertThrows(ApiError.class, () -> resumes.read(requester.session(), fileId)).status);
        var saved = profiles.saveTeacher(tutor.session(), ResumeFixtures.teacher(original.version(), "老师", List.of("DRAWING"),
            List.of("ONLINE"), List.of(), "绘画", null, null, ""));
        var visible = profiles.visibility(tutor.session(), new VersionBody(saved.version()), true, UUID.randomUUID().toString());
        assertArrayEquals(bytes, resumes.read(requester.session(), fileId).content());
        assertEquals(404, assertThrows(ApiError.class, () -> resumes.read(otherTutor.session(), fileId)).status);
        assertEquals(401, assertThrows(ApiError.class, () -> resumes.read(null, fileId)).status);
        var hidden = profiles.visibility(tutor.session(), new VersionBody(visible.version()), false, UUID.randomUUID().toString());
        assertEquals(404, assertThrows(ApiError.class, () -> resumes.read(requester.session(), fileId)).status);
        var replacement = resumes.upload(tutor.session(), hidden.version(), file);
        assertEquals(404, assertThrows(ApiError.class, () -> resumes.read(tutor.session(), fileId)).status);
        assertEquals(409, assertThrows(ApiError.class, () -> resumes.delete(tutor.session(), original.version())).status);
        assertEquals(403, assertThrows(ApiError.class, () -> resumes.delete(requester.session(), null)).status);
        resumes.delete(tutor.session(), replacement.version());
        assertNull(profiles.get(tutor.session()).teacher().get("resumePdfUrl"));
    }

    @Test void avatarReplacementFollowsProfileTransaction(@TempDir Path directory) throws Exception {
        User owner = user("REQUESTER");
        var avatars = new AvatarService(auth, db, directory.toString());
        var tx = new TransactionTemplate(transactionManager);
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(30, 20, BufferedImage.TYPE_INT_RGB), "png", bytes);
        var file = new MockMultipartFile("file", "synthetic.png", "image/png", bytes.toByteArray());
        var original = tx.execute(status -> avatars.upload(owner.session(), file));
        assertNotNull(original);
        assertEquals(404,assertThrows(ApiError.class,()->avatars.sharedTeacherAvatar(owner.id())).status);
        assertEquals(original, profiles.get(owner.session()).avatarUrl());

        var rolledBack = tx.execute(status -> {
            String url = avatars.upload(owner.session(), file);
            status.setRollbackOnly();
            return url;
        });
        assertNotNull(rolledBack);
        assertFalse(Files.exists(directory.resolve(rolledBack.substring(AvatarService.URL_PREFIX.length()))));
        assertEquals(original, profiles.get(owner.session()).avatarUrl());
        assertTrue(Files.exists(directory.resolve(original.substring(AvatarService.URL_PREFIX.length()))));

        var replacement = tx.execute(status -> avatars.upload(owner.session(), file));
        assertNotEquals(original, replacement);
        assertEquals(replacement, auth.me(auth.current(owner.session(), false)).avatarUrl());
        assertFalse(Files.exists(directory.resolve(original.substring(AvatarService.URL_PREFIX.length()))));
        assertEquals(401, assertThrows(ApiError.class, () -> avatars.upload(null, file)).status);
    }
    @Test void verificationNeedsExplicitConfirmationAndCrossBrowserPassword() {
        String account = "test_" + UUID.randomUUID().toString().replace("-", "").substring(0, 11);
        Registration r = auth.register(new RegisterBody(account, password, account + "@example.invalid", true,true));
        created.add(db.queryForObject("SELECT id FROM accounts WHERE registration_flow_id=?", UUID.class, r.registrationFlowId()));
        assertEquals(true, auth.inspect(verificationToken, null).get("requiresRegistrationPassword"));
        assertThrows(ApiError.class, () -> auth.login(new LoginBody(account, password)));
        assertThrows(ApiError.class, () -> auth.verify(new VerifyBody(verificationToken, null), null));
        auth.verify(new VerifyBody(verificationToken, password), null);
        assertEquals(false, auth.inspect(verificationToken, r.context()).get("valid"));
        assertNotNull(auth.login(new LoginBody(account.toUpperCase(java.util.Locale.ROOT), password)).session());
    }
    @Test void eightCharacterPasswordTriggersVerificationMailAndCanLoginAfterConfirmation() {
        String account = "test_" + UUID.randomUUID().toString().replace("-", "").substring(0, 11);
        String email = account + "@example.invalid", shortPassword = "Abcd1234";
        Registration registration = auth.register(new RegisterBody(account, shortPassword, email, true,true));
        created.add(db.queryForObject("SELECT id FROM accounts WHERE registration_flow_id=?", UUID.class, registration.registrationFlowId()));
        assertTrue(registration.mailAccepted());
        verify(mail).send(eq(email), anyString(), eq(false));
        assertNotNull(verificationToken);
        auth.verify(new VerifyBody(verificationToken, null), registration.context());
        assertNotNull(auth.login(new LoginBody(account, shortPassword)).session());
    }
    @Test void concurrentIdentityChoiceHasExactlyOneWinner() throws Exception {
        User u = user(null);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var start = new java.util.concurrent.CountDownLatch(1);
            List<Callable<Boolean>> tasks = List.of(
                () -> { start.await(); try { auth.identity(u.session(), new IdentityBody("REQUESTER")); return true; } catch (ApiError e) { assertEquals(409, e.status); return false; } },
                () -> { start.await(); try { auth.identity(u.session(), new IdentityBody("TUTOR")); return true; } catch (ApiError e) { assertEquals(409, e.status); return false; } }
            );
            var first = executor.submit(tasks.get(0)); var second = executor.submit(tasks.get(1)); start.countDown();
            assertNotEquals(first.get(15, java.util.concurrent.TimeUnit.SECONDS), second.get(15, java.util.concurrent.TimeUnit.SECONDS));
        }
        assertFalse(auth.current(u.session(), false).operator());
    }
    @Test void profilePublicationRequiresCompletenessAndUsesVersionsAndReceipts() {
        User tutor = user("TUTOR"), requester = user("REQUESTER");
        Profile draft = profiles.saveTeacher(tutor.session(), ResumeFixtures.teacher(0L, "", List.of(), List.of(), List.of(), "", null, null, ""));
        assertThrows(ApiError.class, () -> profiles.visibility(tutor.session(), new VersionBody(draft.version()), true, UUID.randomUUID().toString()));
        Profile filled = profiles.saveTeacher(tutor.session(), ResumeFixtures.teacher(draft.version(), "合成老师", List.of("DRAWING"), List.of("ONLINE"), List.of(), "自述资料", null, null, ""));
        assertEquals(false, filled.teacher().get("public"));
        assertThrows(ApiError.class, () -> profiles.publicTeacher(requester.session(), tutor.id()));
        String key = UUID.randomUUID().toString();
        Profile published = profiles.visibility(tutor.session(), new VersionBody(filled.version()), true, key);
        Profile repeated = profiles.visibility(tutor.session(), new VersionBody(filled.version()), true, key);
        assertEquals(published.version(), repeated.version());
        assertEquals(true, repeated.teacher().get("public"));
        var publicView = profiles.publicTeacher(requester.session(), tutor.id());
        for (String privateField : List.of("email", "phone", "wechat", "passwordHash", "account")) assertFalse(publicView.containsKey(privateField));
        assertThrows(ApiError.class, () -> profiles.publicTeacher(null, tutor.id()));
        var shared=profiles.sharedTeacher(tutor.id());
        assertEquals("合成老师",shared.get("displayName"));
        for(String field:List.of("email","phone","wechat","account","resumePdfUrl","resumePdfName","casesJson"))
            assertFalse(shared.containsKey(field));
        assertThrows(ApiError.class, () -> profiles.saveTeacher(tutor.session(), ResumeFixtures.teacher(filled.version(), "旧版本", List.of(), List.of(), List.of(), "", null, null, "")));
        Profile stopped = profiles.visibility(tutor.session(), new VersionBody(published.version()), false, UUID.randomUUID().toString());
        assertEquals(false, stopped.teacher().get("public"));
        assertEquals(404,assertThrows(ApiError.class,()->profiles.sharedTeacher(tutor.id())).status);
        assertThrows(ApiError.class, () -> profiles.publicTeacher(requester.session(), tutor.id()));
    }
    @Test void passwordResetConsumesAllResetTokensAndRevokesOldSessions() {
        User u = user("REQUESTER");
        String email = auth.current(u.session(), false).email();
        auth.forgot(email); String first = resetToken;
        auth.forgot(email); String second = resetToken;
        assertNotEquals(first, second);
        auth.reset(new ResetBody(second, "new synthetic password 456"));
        assertThrows(ApiError.class, () -> auth.current(u.session(), false));
        assertThrows(ApiError.class, () -> auth.reset(new ResetBody(first, "another synthetic password 789")));
        assertThrows(ApiError.class, () -> auth.reset(new ResetBody(second, "another synthetic password 789")));
    }
    @Test void managedOperatorLogsInWithoutMailboxAndCannotRequestEmailReset() {
        User u=user(null);
        String marker="operator_"+u.id()+"@operators.linke.invalid";
        db.update("UPDATE accounts SET operator_granted=true,email=?,email_key=? WHERE id=?",marker,marker,u.id());
        String account=db.queryForObject("SELECT account FROM accounts WHERE id=?",String.class,u.id());
        LoginResult login=auth.login(new LoginBody(account,password));
        assertTrue(login.me().operatorGranted());
        assertEquals("",login.me().email());
        assertFalse(login.me().emailVerified());
        assertNull(login.me().businessIdentity());
        auth.forgot(marker);
        verify(mail,never()).resetAfterCommit(eq(marker),anyString());
        assertEquals(0,db.queryForObject("SELECT count(*) FROM email_tokens WHERE account_id=? AND purpose='RESET'",Integer.class,u.id()));
        assertEquals(u.id(),auth.current(login.session(),false).id());
    }
    @Test void expiredVerificationAndResetTokensCannotBeConsumed() {
        String account="test_"+UUID.randomUUID().toString().replace("-","").substring(0,11);
        Registration registration=auth.register(new RegisterBody(account,password,account+"@example.invalid",true,true));
        UUID id=db.queryForObject("SELECT id FROM accounts WHERE registration_flow_id=?",UUID.class,registration.registrationFlowId());created.add(id);
        String verify=verificationToken;
        db.update("UPDATE email_tokens SET expires_at=clock_timestamp()-interval '1 second' WHERE account_id=?",id);
        assertEquals(false,auth.inspect(verify,registration.context()).get("valid"));
        assertEquals("LINK_INVALID",assertThrows(ApiError.class,()->auth.verify(new VerifyBody(verify,password),null)).code);
        User u=user("REQUESTER");auth.forgot(auth.current(u.session(),false).email());String reset=resetToken;
        db.update("UPDATE email_tokens SET expires_at=clock_timestamp()-interval '1 second' WHERE account_id=? AND purpose='RESET'",u.id());
        assertEquals("LINK_INVALID",assertThrows(ApiError.class,()->auth.reset(new ResetBody(reset,"expired synthetic reset password"))).code);
        assertEquals(u.id(),auth.current(u.session(),false).id());
    }
}
