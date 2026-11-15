#include "OtaManager.h"

#include <Update.h>
#include <esp_ota_ops.h>
#include <esp_task_wdt.h>
#include <mbedtls/sha256.h>
#include <mbedtls/version.h>

#include "../Log.h"
#include "../power/PmLocks.h"
#include "config.h"

#ifndef EW_OTA_SEM_BATERIA
#define EW_OTA_SEM_BATERIA 0
#endif

namespace ew {

namespace {
#if MBEDTLS_VERSION_NUMBER >= 0x03000000
inline void shaStart(mbedtls_sha256_context* c) { mbedtls_sha256_starts(c, 0); }
inline void shaUpdate(mbedtls_sha256_context* c, const uint8_t* d, size_t n) { mbedtls_sha256_update(c, d, n); }
inline void shaFinish(mbedtls_sha256_context* c, uint8_t out[32]) { mbedtls_sha256_finish(c, out); }
#else
inline void shaStart(mbedtls_sha256_context* c) { mbedtls_sha256_starts_ret(c, 0); }
inline void shaUpdate(mbedtls_sha256_context* c, const uint8_t* d, size_t n) { mbedtls_sha256_update_ret(c, d, n); }
inline void shaFinish(mbedtls_sha256_context* c, uint8_t out[32]) { mbedtls_sha256_finish_ret(c, out); }
#endif

constexpr uint32_t kStallTimeoutMs = 15000;
constexpr size_t kChunk = 2048;
}  // namespace

void OtaManager::begin(ConfigStore* store, Reporter reporter) {
    store_ = store;
    report_ = reporter;
    const esp_partition_t* running = esp_ota_get_running_partition();
    esp_ota_img_states_t state = ESP_OTA_IMG_UNDEFINED;
    const bool haveState = running && esp_ota_get_state_partition(running, &state) == ESP_OK;
    if (haveState && state == ESP_OTA_IMG_PENDING_VERIFY) {
        pendingVerify_ = true;
        verifyDeadline_ = millis() + SELF_TEST_DEADLINE_MS;
        store_->loadPendingOta(pending_);
        LOGW("ota", "versao %s em verificacao: autoteste em ate %lus (sensores, Wi-Fi e servidor)", FW_VERSION,
             static_cast<unsigned long>(SELF_TEST_DEADLINE_MS / 1000));
        return;
    }
    PendingOta p;
    if (store_->loadPendingOta(p)) {
        if (p.version == FW_VERSION) {
            // confirmada antes de um reinício, mas o resultado não chegou a ser registrado
            report_(p.jobId, "succeeded", p.version, nullptr);
        } else {
            const esp_partition_t* invalid = esp_ota_get_last_invalid_partition();
            LOGE("ota", "a versao %s nao se confirmou; voltamos para a %s", p.version.c_str(), FW_VERSION);
            report_(p.jobId, "rolled_back", p.version, invalid ? "self_test_failed" : "image_invalid");
        }
        store_->clearPendingOta();
    }
}

bool OtaManager::loop(uint32_t now, bool wifiConnected, bool accelOk, bool ppgOk) {
    if (!pendingVerify_) return false;
#if ELDERWATCH_FORCE_SELFTEST_FAIL
    // build de teste do critério "i" do PI: falha de propósito para provar o retorno automático
    (void)wifiConnected;
    (void)accelOk;
    (void)ppgOk;
    if (static_cast<int32_t>(now - (verifyDeadline_ - SELF_TEST_DEADLINE_MS + 20000)) >= 0) {
        LOGE("ota", "AUTOTESTE FORCADO A FALHAR (build esp32c3-falha-autoteste): voltando a versao anterior");
        delay(200);
        esp_ota_mark_app_invalid_rollback_and_reboot();
    }
    return false;
#else
    if (!ppgOk) {
        static bool warned = false;
        if (!warned) LOGW("ota", "sensor optico nao respondeu no autoteste (nao bloqueia a confirmacao)");
        warned = true;
    }
    if (accelOk && wifiConnected && telemetryOk_) {
        if (esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) {
            pendingVerify_ = false;
            LOGI("ota", "versao %s confirmada", FW_VERSION);
            report_(pending_.jobId, "succeeded", String(FW_VERSION), nullptr);
            store_->clearPendingOta();
            return true;
        }
    }
    if (static_cast<int32_t>(now - verifyDeadline_) >= 0) {
        LOGE("ota", "autoteste nao concluido em %lus (acelerometro %s, Wi-Fi %s, servidor %s): voltando a versao anterior",
             static_cast<unsigned long>(SELF_TEST_DEADLINE_MS / 1000), accelOk ? "ok" : "falhou",
             wifiConnected ? "ok" : "falhou", telemetryOk_ ? "ok" : "falhou");
        delay(200);
        esp_ota_mark_app_invalid_rollback_and_reboot();
    }
    return false;
#endif
}

OtaManager::Decision OtaManager::decide(const proto::OtaOffer& offer, bool batteryValid, uint8_t batteryPct,
                                        bool alertActive) {
    if (busy_ || pendingVerify_) return Decision::Ignore;
    const String job(offer.jobId.c_str());
    const String version(offer.version.c_str());
    if (version == FW_VERSION) {
        if (postponedJob_ != job || postponedReason_ != 2) {  // informa uma vez por job
            postponedJob_ = job;
            postponedReason_ = 2;
            report_(job, "succeeded", version, nullptr);  // já está nesta versão
        }
        return Decision::AlreadyCurrent;
    }
    int reason = -1;
    // RNF09 (UC04 3a). Na pulseira de bancada (EW_OTA_SEM_BATERIA), uma bateria que não dá para ler
    // não trava a atualização: sem isso, um divisor solto obrigaria a abrir a caixa para cada versão
    const bool unreadableBatteryOk = EW_OTA_SEM_BATERIA && !batteryValid;
    if (!unreadableBatteryOk && (!batteryValid || batteryPct < OTA_MIN_BATTERY_PCT)) reason = 0;
    else if (alertActive) reason = 1;                                    // RN06
    if (reason >= 0) {
        if (postponedJob_ != job || postponedReason_ != reason) {
            postponedJob_ = job;
            postponedReason_ = reason;
            LOGI("ota", "atualizacao %s adiada: %s", version.c_str(), reason == 0 ? "bateria abaixo de 40%" : "alerta em andamento");
            report_(job, "postponed", version, reason == 0 ? "low_battery" : "alert_pending");
        }
        return reason == 0 ? Decision::PostponeBattery : Decision::PostponeAlert;
    }
    return Decision::Start;
}

OtaManager::Result OtaManager::install(const proto::OtaOffer& offer, ApiClient& api,
                                       const std::function<bool()>& abortCheck) {
    pm::Guard awake(pm::Lock::Ota);  // download e gravação sem light sleep, CPU no máximo
    busy_ = true;
    const String job(offer.jobId.c_str());
    const String version(offer.version.c_str());
    LOGI("ota", "baixando a versao %s (%lu bytes)", version.c_str(), static_cast<unsigned long>(offer.size));
    report_(job, "downloading", version, nullptr);

    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    shaStart(&sha);
    const char* error = nullptr;
    bool aborted = false;
    uint32_t written = 0;
    const int code = api.getStream(String(offer.url.c_str()), [&](Stream& s, int len, const String&) -> bool {
        if (len >= 0 && static_cast<uint32_t>(len) != offer.size) {
            error = "download_failed";
            return false;
        }
        if (!Update.begin(offer.size, U_FLASH)) {
            error = "write_failed";
            return false;
        }
        static uint8_t buf[kChunk];
        uint32_t lastData = millis();
        while (written < offer.size) {
            esp_task_wdt_reset();
            if (abortCheck()) {
                aborted = true;
                Update.abort();
                return false;
            }
            const int avail = s.available();
            if (avail <= 0) {
                if (millis() - lastData > kStallTimeoutMs) {
                    error = "download_failed";
                    Update.abort();
                    return false;
                }
                delay(5);
                continue;
            }
            size_t want = static_cast<size_t>(avail);
            if (want > kChunk) want = kChunk;
            if (want > offer.size - written) want = offer.size - written;
            const size_t n = s.readBytes(buf, want);
            if (n == 0) continue;
            lastData = millis();
            shaUpdate(&sha, buf, n);
            if (Update.write(buf, n) != n) {
                error = "write_failed";
                Update.abort();
                return false;
            }
            written += n;
        }
        return true;
    });
    uint8_t digest[32];
    shaFinish(&sha, digest);
    mbedtls_sha256_free(&sha);
    busy_ = false;

    if (aborted) {
        LOGW("ota", "download interrompido: alerta em andamento (RN06)");
        report_(job, "postponed", version, "alert_pending");
        return Result::Postponed;
    }
    if (code != 200 || error || written != offer.size) {
        if (Update.isRunning()) Update.abort();
        LOGE("ota", "falha no download (HTTP %d, %lu de %lu bytes)", code, static_cast<unsigned long>(written),
             static_cast<unsigned long>(offer.size));
        report_(job, "failed", version, error ? error : "download_failed");
        return Result::Failed;
    }
    char hex[65];
    for (int i = 0; i < 32; ++i) snprintf(hex + 2 * i, 3, "%02x", digest[i]);
    if (offer.sha256 != hex) {
        Update.abort();
        LOGE("ota", "SHA-256 nao confere (UC04 4a): imagem descartada");
        report_(job, "failed", version, "sha256_mismatch");
        return Result::Failed;
    }
    if (!Update.end(true)) {  // valida a imagem e marca a nova partição para o próximo boot
        LOGE("ota", "imagem recusada pelo ESP-IDF: %s", Update.errorString());
        report_(job, "failed", version, "image_invalid");
        return Result::Failed;
    }
    PendingOta p;
    p.jobId = job;
    p.version = version;
    p.fromVersion = FW_VERSION;
    store_->savePendingOta(p);
    report_(job, "installed", version, nullptr);
    LOGI("ota", "versao %s gravada; reiniciando para o autoteste", version.c_str());
    return Result::Installed;
}

}  // namespace ew
