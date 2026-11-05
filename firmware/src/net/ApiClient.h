#pragma once
// Cliente HTTP(S) da API da pulseira. Em HTTPS valida o certificado do servidor com o pacote de
// autoridades raiz da Mozilla embutido no firmware (RNF07) e reaproveita a conexão (keep-alive)
// para economizar o handshake TLS, que é a operação de rede mais cara para a bateria.
#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>

#include <functional>
#include <string>

namespace ew {

struct HttpResult {
    int status = 0;  ///< código HTTP, ou negativo em erro de rede (códigos do HTTPClient)
    std::string body;
    uint32_t rttMs = 0;
    bool ok() const { return status >= 200 && status < 300; }
};

class ApiClient {
public:
    using StreamHandler = std::function<bool(Stream& stream, int contentLength, const String& sha256Header)>;

    void configure(const String& baseUrl, const String& token);
    bool configured() const { return base_.length() > 0 && token_.length() > 0; }
    bool https() const { return https_; }

    HttpResult postJson(const char* path, const std::string& body);
    /// GET com o corpo entregue em fluxo (download de firmware). Retorna o código HTTP.
    int getStream(const String& pathOrUrl, const StreamHandler& handler);
    /// Fecha a conexão mantida (antes de um download longo ou ao trocar de servidor).
    void disconnect();

private:
    WiFiClient& client();
    String url(const String& pathOrUrl) const;
    void addHeaders(HTTPClient& http);

    String base_;
    String token_;
    bool https_ = false;
    WiFiClient plain_;
    WiFiClientSecure secure_;
    HTTPClient http_;
};

}  // namespace ew
