package com.cypher.md.auth

import android.app.Activity
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

internal suspend fun pickGoogleAccount(activity: Activity): GoogleIdTokenCredential {
    val resource = activity.resources.getIdentifier("default_web_client_id", "string", activity.packageName)
    if (resource == 0) throw AccountDenied("Google sign-in is not configured for this APK. Register its signing fingerprint and download the updated Firebase configuration.")
    val option = GetSignInWithGoogleOption.Builder(activity.getString(resource)).build()
    val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
    val credential = CredentialManager.create(activity).getCredential(activity, request).credential
    if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
        throw AccountDenied("Google did not return an ID credential.")
    return GoogleIdTokenCredential.createFrom(credential.data)
}
