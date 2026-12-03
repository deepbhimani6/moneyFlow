const mongoose = require("mongoose");
const { capitalizeName } = require("../utils/formatters");

const toPaySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      index: true,
      default: null,
    },
    entryCreator: {
      type: String,
      trim: true,
      default: "",
    },
    payer: {
      type: String,
      trim: true,
      default: "",
    },
    toPay: {
      type: String,
      trim: true,
      default: "",
    },
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      default: null,
    },
    type: {
      type: String,
      enum: ["Add Balance", "Expense", "Loan", "Paid", "Split", "To Pay", "Installment"],
      required: [true, "Type is required"],
      default: "Expense",
    },
    paymentStatus: {
      type: String,
      enum: ["Pending", "Paid"],
      default: "Pending",
    },
    status: {
      type: String,
      default: function () {
        return this.type || "Expense";
      },
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0, "Amount cannot be negative"],
    },
    date: {
      type: String,
      required: true, // Format: YYYY-MM-DD
    },
    time: {
      type: String,
      required: true, // Format: HH:mm
    },
    // Split metadata
    isSplit: {
      type: Boolean,
      default: false,
    },
    splitGroupId: {
      type: String,
      default: null,
    },
    originalTotalAmount: {
      type: Number,
      default: null,
    },
    isMine: {
      type: Boolean,
      default: false,
    },
    creatorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      index: true,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    isAutoSettled: {
      type: Boolean,
      default: false,
    },
    settlementGroupId: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } },
);

toPaySchema
  .virtual("EntryCreator")
  .get(function () {
    return this.entryCreator;
  })
  .set(function (v) {
    this.entryCreator = v;
  });

toPaySchema
  .virtual("fromName")
  .get(function () {
    return this.toPay || this.entryCreator;
  })
  .set(function (v) {
    if (!this.toPay) this.toPay = v;
  });

toPaySchema
  .virtual("forName")
  .get(function () {
    return this.payer;
  })
  .set(function (v) {
    if (!this.payer) this.payer = v;
  });

toPaySchema
  .virtual("forFromName")
  .get(function () {
    return this.toPay || this.entryCreator;
  })
  .set(function (v) {
    if (!this.toPay) this.toPay = v;
    if (!this.entryCreator) this.entryCreator = v;
  });

toPaySchema.pre("validate", function () {
  if (!this.payer && this.entryCreator) {
    this.payer = this.entryCreator;
  }
  if (!this.entryCreator && this.payer) {
    this.entryCreator = this.payer;
  }
  if (this.type === "Installment") {
    this.paymentStatus = "Paid";
    this.status = "Installment";
  }
});

toPaySchema.pre("save", function () {
  if (this.isModified("entryCreator") && this.entryCreator) {
    this.entryCreator = capitalizeName(this.entryCreator);
  }
  if (this.isModified("payer") && this.payer) {
    this.payer = capitalizeName(this.payer);
  }
  if (this.isModified("toPay") && this.toPay) {
    this.toPay = capitalizeName(this.toPay);
  }
});

module.exports = mongoose.model("ToPay", toPaySchema, "to-pay");
