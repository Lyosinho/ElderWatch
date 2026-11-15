#include "WifiProvisioning.h"

#include <WiFi.h>
#include <wifi_provisioning/manager.h>
#include <wifi_provisioning/scheme_softap.h>

#include <atomic>
#include <cstring>

#include "../Log.h"
#include "config.h"

namespace ew {

namespace {
constexpr uint32_t kCloseWaitMs = 3000;  // depois de pedir o fim, espera o evento PROV_END

std::atomic<bool> gSuccess{false};
std::atomic<bool> gPhoneJoined{false};
std::atomic<bool> gPhoneLeft{false};
std::atomic<bool> gEnded{false};
std::atomic<int> gFailReason{-1};  // wifi_prov_sta_fail_reason_t; -1 = nenhuma
char gSsid[33];
char gPass[65];

// Roda na tarefa de eventos do Wi-Fi: só copia e sinaliza; o laço principal decide o resto.
void onProvEvent(arduino_event_id_t event, arduino_event_info_t info) {
    switch (event) {
        case ARDUINO_EVENT_PROV_CRED_RECV:
            memcpy(gSsid, info.prov_cred_recv.ssid, 32);
            gSsid[32] = '\0';
            memcpy(gPass, info.prov_cred_recv.password, 64);
            gPass[64] = '\0';
            break;
        case ARDUINO_EVENT_PROV_CRED_FAIL:
            gFailReason = static_cast<int>(info.prov_fail_reason);
            wifi_prov_mgr_reset_sm_state_on_failure();  // o app pode mandar outra senha
            break;
        case ARDUINO_EVENT_PROV_CRED_SUCCESS:
            gSuccess = true;
            break;
        case ARDUINO_EVENT_PROV_END:
            gEnded = true;
            break;
        case ARDUINO_EVENT_WIFI_AP_STACONNECTED:
            gPhoneJoined = true;
            break;
        case ARDUINO_EVENT_WIFI_AP_STADISCONNECTED:
            gPhoneLeft = true;
            break;
        default:
            break;
    }
}
}  // namespace

bool WifiProvisioning::start(const char* name, const char* pop, uint32_t now, uint32_t windowMs, uint32_t extendMs) {
    if (active_) return true;
    static bool registered = false;
    if (!registered) {
        WiFi.onEvent(onProvEvent);
        registered = true;
    }
    gSuccess = false;
    gPhoneJoined = false;
    gPhoneLeft = false;
    gEnded = false;
    gFailReason = -1;
    wifi_prov_mgr_config_t config = {};  // sem tratadores extras: os eventos chegam pelo laço do Arduino
    config.scheme = wifi_prov_scheme_softap;
    if (wifi_prov_mgr_init(config) != ESP_OK) {
        LOGE("prov", "gerenciador de provisionamento nao iniciou");
        return false;
    }
    if (wifi_prov_mgr_start_provisioning(WIFI_PROV_SECURITY_1, pop, name, PROV_AP_PASSWORD) != ESP_OK) {
        LOGE("prov", "ponto de acesso nao abriu");
        wifi_prov_mgr_deinit();
        return false;
    }
    active_ = true;
    closing_ = false;
    deadline_ = now + windowMs;
    extendMs_ = extendMs;
    return true;
}

WifiProvisioning::Result WifiProvisioning::poll(uint32_t now, String& ssid, String& pass) {
    if (!active_) return Result::None;
    if (gPhoneJoined.exchange(false)) {
        // escolher a rede e digitar a senha leva tempo: a janela não fecha com o celular conectado
        if (!closing_ && static_cast<int32_t>(now + extendMs_ - deadline_) > 0) deadline_ = now + extendMs_;
        return Result::PhoneJoined;
    }
    if (gPhoneLeft.exchange(false)) return Result::PhoneLeft;
    const int fail = gFailReason.exchange(-1);
    if (fail >= 0) return fail == WIFI_PROV_STA_AUTH_ERROR ? Result::WrongPassword : Result::NotFound;
    if (gSuccess.exchange(false)) {
        ssid = gSsid;
        pass = gPass;
        memset(gPass, 0, sizeof(gPass));
        return Result::Connected;
    }
    if (gEnded.exchange(false)) {
        active_ = false;
        return Result::Closed;
    }
    if (static_cast<int32_t>(now - deadline_) < 0) return Result::None;
    if (!closing_) {
        closing_ = true;
        wifi_prov_mgr_stop_provisioning();
        deadline_ = now + kCloseWaitMs;
        return Result::None;
    }
    active_ = false;  // o fim não chegou a tempo: considera fechada
    return Result::Closed;
}

}  // namespace ew
