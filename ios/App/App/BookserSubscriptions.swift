import Foundation
import UIKit
import StoreKit
import Capacitor

/// Family subscriptions remain device-verified. Education purchases are bound
/// to a server-issued teacher UUID. Only the transaction ID goes to the API.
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
        CAPPluginMethod(name: "educationEnvironment", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "educationOffers", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buyEducation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restoreEducation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "confirmEducation", returnType: CAPPluginReturnPromise),
    ]
    private static let monthly = "bookser_pro_monthly"
    private static let education = ["bookser_class_monthly", "bookser_school_monthly"]
    @MainActor private var teacherOffers: [String: Product] = [:]
    @MainActor private var teacherAccount: UUID?
    private var updates: Task<Void, Never>?
    @MainActor private var displayed: Product?
    @MainActor private var busy = false

    override func load() {
        super.load()
        updates = Task { @MainActor [weak self] in
            for await result in StoreKit.Transaction.updates {
                guard !Task.isCancelled else { return }
                guard case .verified(let transaction) = result else { continue }
                if Self.education.contains(transaction.productID) {
                    // The backend must accept the transaction before finish().
                    self?.notifyListeners("educationChanged", data: [:])
                    continue
                }
                guard transaction.productID == Self.monthly else { continue }
                self?.notifyListeners("changed", data: [:])
                await transaction.finish()
            }
        }
    }

    deinit { updates?.cancel() }

    /// Only the classroom uses this routing decision. Never guess production
    /// when an AppTransaction is present but cannot be verified.
    @objc func educationEnvironment(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard #available(iOS 16.0, *) else {
                // iOS 15 has no AppTransaction. A sandbox receipt cannot be
                // proven here, so it must never be sent to the live classroom.
                guard Bundle.main.appStoreReceiptURL?.lastPathComponent == "receipt" else {
                    call.reject("A production receipt is required on iOS 15.", "UNAVAILABLE")
                    return
                }
                call.resolve(["environment": "Production"])
                return
            }
            do {
                let result = try await StoreKit.AppTransaction.shared
                guard case .verified(let app) = result, app.bundleID == "kz.bookser.app" else {
                    call.reject("Unverified app transaction.", "UNVERIFIED")
                    return
                }
                if app.environment == .production {
                    call.resolve(["environment": "Production"])
                } else if app.environment == .sandbox {
                    call.resolve(["environment": "Sandbox", "proof": result.jwsRepresentation])
                } else {
                    call.reject("Unsupported classroom environment.", "UNAVAILABLE")
                }
            } catch { call.reject("Unable to verify the classroom environment.", "UNAVAILABLE") }
        }
    }

    @objc func educationOffers(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let account = UUID(uuidString: call.getString("account") ?? "") else {
                call.reject("Missing teacher account.", "UNAVAILABLE")
                return
            }
            do {
                let available = try await Product.products(for: Self.education)
                var offers: [[String: String]] = []
                teacherOffers.removeAll()
                teacherAccount = account
                for product in available {
                    guard Self.education.contains(product.id), product.type == .autoRenewable,
                          let period = product.subscription?.subscriptionPeriod,
                          period.unit == .month, period.value == 1, product.price > 0 else { continue }
                    teacherOffers[product.id] = product
                    offers.append(["productId": product.id, "price": product.displayPrice,
                                   "currency": product.priceFormatStyle.currencyCode,
                                   "amount": NSDecimalNumber(decimal: product.price).stringValue])
                }
                call.resolve(["offers": offers])
            } catch { call.reject("Unable to load education plans.", "STORE_ERROR") }
        }
    }

    @MainActor private func educationResult(_ call: CAPPluginCall, _ tx: StoreKit.Transaction, _ account: UUID) {
        guard Self.education.contains(tx.productID), tx.productType == .autoRenewable,
              tx.revocationDate == nil, !tx.isUpgraded, tx.appAccountToken == account else {
            call.reject("Sign in with the original teacher account.", "ACCOUNT")
            return
        }
        call.resolve(["transactionId": String(tx.id), "productId": tx.productID])
    }

    @objc func buyEducation(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !busy, let account = UUID(uuidString: call.getString("account") ?? ""),
                  account == teacherAccount, let id = call.getString("productId"),
                  let item = teacherOffers[id], item.displayPrice == call.getString("price") else {
                call.reject("Refresh the teacher plans.", "UNAVAILABLE")
                return
            }
            busy = true
            defer { busy = false }
            for await result in StoreKit.Transaction.currentEntitlements {
                guard case .verified(let existing) = result, Self.education.contains(existing.productID),
                      existing.revocationDate == nil, !existing.isUpgraded else { continue }
                guard existing.appAccountToken == account else {
                    call.reject("Another teacher already has this purchase.", "ACCOUNT")
                    return
                }
                if existing.productID == id {
                    educationResult(call, existing, account)
                    return
                }
            }
            do {
                switch try await item.purchase(options: [.appAccountToken(account)]) {
                case .success(.verified(let tx)):
                    guard tx.productID == item.id else {
                        call.reject("Unexpected product.", "UNVERIFIED")
                        return
                    }
                    educationResult(call, tx, account)
                case .success(.unverified(_, _)): call.reject("Unverified purchase.", "UNVERIFIED")
                case .pending: call.reject("Awaiting approval.", "PENDING")
                case .userCancelled: call.resolve(["cancelled": true])
                @unknown default: call.reject("Unknown result.", "STORE_ERROR")
                }
            } catch { call.reject("Unable to purchase.", "STORE_ERROR") }
        }
    }

    @objc func restoreEducation(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !busy, let account = UUID(uuidString: call.getString("account") ?? "") else {
                call.reject("Teacher account unavailable.", "UNAVAILABLE")
                return
            }
            busy = true
            defer { busy = false }
            if call.getBool("sync") == true {
                do { try await AppStore.sync() }
                catch { call.reject("Unable to restore.", "STORE_ERROR"); return }
            }
            for await result in StoreKit.Transaction.currentEntitlements {
                guard case .verified(let tx) = result, Self.education.contains(tx.productID),
                      tx.appAccountToken == account, tx.revocationDate == nil, !tx.isUpgraded else { continue }
                educationResult(call, tx, account)
                return
            }
            call.resolve(["empty": true])
        }
    }

    @objc func confirmEducation(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let account = UUID(uuidString: call.getString("account") ?? ""),
                  let id = call.getString("transactionId") else {
                call.reject("Missing purchase.", "UNAVAILABLE")
                return
            }
            for await result in StoreKit.Transaction.unfinished {
                guard case .verified(let tx) = result, Self.education.contains(tx.productID),
                      tx.appAccountToken == account, String(tx.id) == id else { continue }
                await tx.finish()
                break
            }
            call.resolve()
        }
    }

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
