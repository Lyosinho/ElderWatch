#include "ApiClient.h"

#include <esp_wifi.h>

#include "../Log.h"
#include "../power/PmLocks.h"
#include "config.h"

// Pacote de CAs raiz gerado por tools/gen_crt_bundle.py e embutido via board_build.embed_files.
// O nome do símbolo depende de quem embute o arquivo: o PlatformIO (caminho completo) ou o
// ESP-IDF no ambiente esp32c3-lowpower (só o nome do arquivo).
#if defined(EW_IDF_EMBED) && EW_IDF_EMBED
extern const uint8_t rootca_crt_bundle_start[] asm("_binary_x509_crt_bundle_bin_start");
#else
extern const uint8_t rootca_crt_bundle_start[] asm("_binary_certs_x509_crt_bundle_bin_start");
#endif

namespace ew {

namespace {
// Durante uma requisição a CPU fica acordada na frequência máxima (pm::Lock::Net) e, no baixo
// consumo, o rádio passa a acordar a cada beacon (DTIM) em vez de a cada 3: as respostas não
// esperam ~300 ms por pacote, o que encurta o tempo de rádio ligado e o handshake TLS.
class RequestPower {
public:
    RequestPower() : guard_(pm::Lock::Net) {
#if EW_LOW_POWER
        esp_wifi_set_ps(WIFI_PS_MIN_MODEM);
#endif
    }
    ~RequestPower() {
#if EW_LOW_POWER
        esp_wifi_set_ps(WIFI_PS_MAX_MODEM);
#endif
    }
    RequestPower(const RequestPower&) = delete;
    RequestPower& operator=(const RequestPower&) = delete;

private:
    pm::Guard guard_;
};
}  // namespace

void ApiClient::configure(const String& baseUrl, const String& token) {
    disconnect();
    base_ = baseUrl;
    while (base_.endsWith("/")) base_.remove(base_.length() - 1);
    token_ = token;
    https_ = base_.startsWith("https://");
    if (https_) {
        secure_.setCACertBundle(rootca_crt_bundle_start);
        secure_.setHandshakeTimeout(TLS_HANDSHAKE_TIMEOUT_S);
    } else if (base_.length()) {
        LOGW("api", "servidor sem HTTPS (%s): use apenas em rede local de desenvolvimento", base_.c_str());
    }
}

WiFiClient& ApiClient::client() { return https_ ? static_cast<WiFiClient&>(secure_) : plain_; }

String ApiClient::url(const String& pathOrUrl) const {
    if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl;
    return base_ + pathOrUrl;
}

void ApiClient::addHeaders(HTTPClient& http) {
    http.addHeader("Authorization", String("Bearer ") + token_);
    http.addHeader("X-Firmware-Version", FW_VERSION);
    http.setUserAgent("ElderWatch/" FW_VERSION);
}

HttpResult ApiClient::postJson(const char* path, const std::string& body) {
    HttpResult r;
    if (!configured()) {
        r.status = -100;
        return r;
    }
    RequestPower power;
    const uint32_t start = millis();
    http_.setReuse(true);
    http_.setTimeout(HTTP_TIMEOUT_MS);
    http_.setConnectTimeout(HTTP_TIMEOUT_MS);
    if (!http_.begin(client(), url(path))) {
        r.status = -101;
        return r;
    }
    addHeaders(http_);
    http_.addHeader("Content-Type", "application/json");
    r.status = http_.POST(reinterpret_cast<uint8_t*>(const_cast<char*>(body.data())), body.size());
    // 204 não tem corpo: com a conexão mantida, getString() esperaria o servidor fechar (~60 s) e
    // estouraria o watchdog da tarefa de rede
    if (r.status > 0 && r.status != 204) {
        const String s = http_.getString();
        r.body.assign(s.c_str(), s.length());
    }
    http_.end();
    if (r.status < 0) disconnect();  // conexão quebrada: a próxima tentativa abre outra
    r.rttMs = millis() - start;
    return r;
}

int ApiClient::getStream(const String& pathOrUrl, const StreamHandler& handler) {
    if (!configured()) return -100;
    RequestPower power;
    disconnect();
    HTTPClient http;
    http.setReuse(false);
    http.setTimeout(HTTP_TIMEOUT_MS);
    http.setConnectTimeout(HTTP_TIMEOUT_MS);
    if (!http.begin(client(), url(pathOrUrl))) return -101;
    addHeaders(http);
    const char* keys[] = {"X-Firmware-Sha256", "X-Firmware-Version"};
    http.collectHeaders(keys, 2);
    const int code = http.GET();
    if (code == 200) {
        WiFiClient* stream = http.getStreamPtr();
        if (!stream || !handler(*stream, http.getSize(), http.header("X-Firmware-Sha256"))) {
            http.end();
            disconnect();
            return -102;
        }
    }
    http.end();
    disconnect();
    return code;
}

void ApiClient::disconnect() {
    http_.end();
    plain_.stop();
    secure_.stop();
}

}  // namespace ew
