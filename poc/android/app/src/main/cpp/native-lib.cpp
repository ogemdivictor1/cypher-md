#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include "node.h"

namespace {
constexpr const char *kTag = "CYPHER-NODE";

void *stderrThread(void *) {
    ssize_t n;
    char buf[2048];
    while ((n = read(STDERR_FILENO, buf, sizeof(buf) - 1)) > 0) {
        if (buf[n - 1] == '\n') --n;
        buf[n] = 0;
        __android_log_write(ANDROID_LOG_ERROR, kTag, buf);
    }
    return nullptr;
}

void *stdoutThread(void *) {
    ssize_t n;
    char buf[2048];
    while ((n = read(STDOUT_FILENO, buf, sizeof(buf) - 1)) > 0) {
        if (buf[n - 1] == '\n') --n;
        buf[n] = 0;
        __android_log_write(ANDROID_LOG_INFO, kTag, buf);
    }
    return nullptr;
}

int redirectStdio() {
    int out[2];
    int err[2];

    setvbuf(stdout, nullptr, _IONBF, 0);
    if (pipe(out) != 0) return -1;
    dup2(out[1], STDOUT_FILENO);

    setvbuf(stderr, nullptr, _IONBF, 0);
    if (pipe(err) != 0) return -1;
    dup2(err[1], STDERR_FILENO);

    pthread_t tOut;
    pthread_t tErr;
    if (pthread_create(&tOut, nullptr, stdoutThread, nullptr) != 0) return -1;
    pthread_detach(tOut);
    if (pthread_create(&tErr, nullptr, stderrThread, nullptr) != 0) return -1;
    pthread_detach(tErr);

    return 0;
}
}

extern "C" JNIEXPORT void JNICALL
Java_com_cypher_md_NodeBridge_configure(
        JNIEnv *env,
        jobject,
        jstring tmpDir,
        jstring homeDir,
        jstring appRoot,
        jstring dataDir) {
    const char *tmp = env->GetStringUTFChars(tmpDir, nullptr);
    const char *home = env->GetStringUTFChars(homeDir, nullptr);
    const char *root = env->GetStringUTFChars(appRoot, nullptr);
    const char *data = env->GetStringUTFChars(dataDir, nullptr);

    setenv("TMPDIR", tmp, 1);
    setenv("TMP", tmp, 1);
    setenv("TEMP", tmp, 1);
    setenv("HOME", home, 1);
    setenv("CYPHER_APP_ROOT", root, 1);
    setenv("CYPHER_DATA_DIR", data, 1);
    setenv("UV_THREADPOOL_SIZE", "2", 1);

    env->ReleaseStringUTFChars(tmpDir, tmp);
    env->ReleaseStringUTFChars(homeDir, home);
    env->ReleaseStringUTFChars(appRoot, root);
    env->ReleaseStringUTFChars(dataDir, data);
}

extern "C" JNIEXPORT jint JNICALL
Java_com_cypher_md_NodeBridge_startNodeWithArguments(JNIEnv *env, jobject, jobjectArray arguments) {
    jsize count = env->GetArrayLength(arguments);

    std::vector<std::string> args;
    args.reserve(static_cast<size_t>(count));
    size_t total = 0;

    for (jsize i = 0; i < count; i++) {
        auto item = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char *raw = env->GetStringUTFChars(item, nullptr);
        args.emplace_back(raw);
        total += args.back().size() + 1;
        env->ReleaseStringUTFChars(item, raw);
        env->DeleteLocalRef(item);
    }

    char *buffer = static_cast<char *>(calloc(total, 1));
    char **argv = static_cast<char **>(calloc(static_cast<size_t>(count), sizeof(char *)));
    if (buffer == nullptr || argv == nullptr) return -1;

    char *cursor = buffer;
    for (jsize i = 0; i < count; i++) {
        memcpy(cursor, args[static_cast<size_t>(i)].c_str(), args[static_cast<size_t>(i)].size());
        argv[i] = cursor;
        cursor += args[static_cast<size_t>(i)].size() + 1;
    }

    if (redirectStdio() != 0) {
        __android_log_write(ANDROID_LOG_ERROR, kTag, "stdio redirect failed");
    }

    int code = node::Start(static_cast<int>(count), argv);

    free(argv);
    free(buffer);

    return static_cast<jint>(code);
}
