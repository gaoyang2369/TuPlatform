package cn.linke;

import java.util.Optional;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

interface WechatIntegrationService {
    enum CheckResult { UNCHECKED, ACCEPTED, REJECTED }
    Optional<String> code2Session(String code); // Returns verified openid only.
    boolean notifyMatchEvent(UUID recipient, UUID matchId, String event);
    CheckResult checkText(String text);
    CheckResult checkMedia(String mediaId);
}

@Service
@ConditionalOnProperty(name = "app.wechat.enabled", havingValue = "false", matchIfMissing = true)
class NoOpWechatIntegrationService implements WechatIntegrationService {
    public Optional<String> code2Session(String code) { return Optional.empty(); }
    public boolean notifyMatchEvent(UUID recipient, UUID matchId, String event) { return false; }
    public CheckResult checkText(String text) { return CheckResult.UNCHECKED; }
    public CheckResult checkMedia(String mediaId) { return CheckResult.UNCHECKED; }
}
