package com.cypher.md

object NodeBridge {
    init {
        System.loadLibrary("native-lib")
    }

    external fun configure(tmpDir: String, homeDir: String, appRoot: String, dataDir: String)
    external fun startNodeWithArguments(arguments: Array<String>): Int
}
