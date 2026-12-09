package com.cypher.md.ui

import org.junit.Assert.*
import org.junit.Test

class PublishedPromoTest {
    private val fields = mapOf<String, Any>("label" to "Launch", "percentOff" to 25L, "active" to true,
        "appliesTo" to "month_30", "uses" to 1L, "maxUses" to 2L)

    @Test fun pausedExhaustedAndMalformedOffersNeverAffectPlanPrices() {
        for (change in listOf("active" to false, "uses" to 2L, "percentOff" to 101L, "percentOff" to 10.5,
                              "maxUses" to -1L, "appliesTo" to "unknown")) {
            assertNull(saleFromFields("LAUNCH", fields + change, 500L))
        }
    }

    @Test fun expiryAndPlanTargetDetermineThePriceWhileAllPlanOffersStillApply() {
        val specific = saleFromFields("MONTH", fields, 500L)!!
        val all = saleFromFields("ALL", fields + mapOf("appliesTo" to "all", "percentOff" to 5L, "maxUses" to 0L), 1000L)!!
        val offers = listOf(specific, all)
        val month = PLANS.first { it.id == "month_30" }
        assertEquals(month.price * 75 / 100, discountedPrice(month, bestSaleFor(month.id, offers, 499L)))
        assertEquals(all, bestSaleFor("day_1", offers, 499L))
        assertEquals(all, bestSaleFor(month.id, offers, 500L))
        assertEquals(month.price, discountedPrice(month, bestSaleFor(month.id, offers, 1000L)))
    }
}
