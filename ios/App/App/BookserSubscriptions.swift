import Foundation
import UIKit
import StoreKit
import Capacitor

/// The Apple account holds the purchase. No receipt, parent credentials or reader
/// profile leaves StoreKit. This bridge only sells the single monthly product.
@objc(BookserSubscriptionsPlugin)
final class BookserSubscriptionsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "BookserSubscriptionsPlugin"
    let jsName = "BookserSubscriptions"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "offer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manage", returnType: CAPPluginReturnPromise),
    ]
    private static let monthly = "bookser_pro_monthly"
    private var updates: Task<Void, Never>?
    @MainActor private var displayed: Product?
    @MainActor private var busy = false

    override func load() {
        super.load()
        updates = Task { @MainActor [weak self] in
            for await result in StoreKit.Transaction.updates {
                guard !Task.isCancelled else { return }
                guard case .verified(let transaction) = result,
                      transaction.productID == Self.monthly else { continue }
                self?.notifyListeners("changed", data: [:])
                await transaction.finish()
            }
        }
    }

    deinit { updates?.cancel() }

    /// currentEntitlements includes subscriptions in their billing grace period.
    /// Only verified, non-revoked Apple transactions may open the reading area.
    private static func entitlement() async -> [String: Any] {
        for await result in StoreKit.Transaction.currentEntitlements {
            guard case .verified(let transaction) = result,
                  transaction.productID == monthly,
                  transaction.productType == .autoRenewable,
                  transaction.revocationDate == nil, !transaction.isUpgraded,
                  let end = transaction.expirationDate else { continue }
            var data: [String: Any] = ["active": true, "productId": monthly,
                                       "expiresAt": end.timeIntervalSince1970 * 1000]
            if let status = await transaction.subscriptionStatus,
               case .verified(let renewal) = status.renewalInfo {
                data["willRenew"] = renewal.willAutoRenew
                data["billingIssue"] = renewal.isInBillingRetry
                if status.state == .inGracePeriod, let until = renewal.gracePeriodExpirationDate {
                    data["expiresAt"] = until.timeIntervalSince1970 * 1000
                }
            }
            return data
        }
        return ["active": false]
    }

    @objc func status(_ call: CAPPluginCall) {
        Task { @MainActor in call.resolve(await Self.entitlement()) }
    }

    @objc func offer(_ call: CAPPluginCall) {
        Task { @MainActor in
            do {
                guard let item = try await Product.products(for: [Self.monthly]).first,
                      item.id == Self.monthly, item.type == .autoRenewable,
                      let period = item.subscription?.subscriptionPeriod,
                      period.unit == .month, period.value == 1, item.price > 0 else {
                    call.reject("Monthly subscription unavailable.", "UNAVAILABLE")
                    return
                }
                displayed = item
                call.resolve(["productId": item.id, "price": item.displayPrice,
                              "currency": item.priceFormatStyle.currencyCode,
                              "priceMicros": NSDecimalNumber(decimal: item.price * 1_000_000).int64Value])
            } catch { call.reject("Unable to load the App Store price.", "STORE_ERROR") }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !busy, let item = displayed, item.id == Self.monthly,
                  call.getString("productId") == item.id, call.getString("price") == item.displayPrice else {
                call.reject("Refresh the monthly offer.", "UNAVAILABLE")
                return
            }
            busy = true
            defer { busy = false }
            do {
                switch try await item.purchase() {
                case .success(.verified(let transaction)):
                    guard transaction.productID == Self.monthly, transaction.revocationDate == nil else {
                        call.reject("Unexpected StoreKit transaction.", "UNVERIFIED")
                        return
                    }
                    let entitlement = await Self.entitlement()
                    call.resolve(entitlement)
                    notifyListeners("changed", data: [:])
                    await transaction.finish()
                case .success(.unverified(_, _)):
                    call.reject("Unable to verify this purchase.", "UNVERIFIED")
                case .pending: call.reject("Awaiting purchase approval.", "PENDING")
                case .userCancelled: call.resolve(["cancelled": true])
                @unknown default: call.reject("Unknown purchase result.", "STORE_ERROR")
                }
            } catch { call.reject("The purchase could not be completed.", "STORE_ERROR") }
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !busy else { call.reject("StoreKit is busy.", "BUSY"); return }
            busy = true
            defer { busy = false }
            do {
                try await AppStore.sync()
                call.resolve(await Self.entitlement())
                notifyListeners("changed", data: [:])
            } catch { call.reject("Unable to restore purchases.", "STORE_ERROR") }
        }
    }

    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = bridge?.viewController?.view.window?.windowScene else {
                call.reject("No active window.", "STORE_ERROR")
                return
            }
            do {
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve()
                notifyListeners("changed", data: [:])
            } catch { call.reject("Unable to open Subscriptions.", "STORE_ERROR") }
        }
    }
}
