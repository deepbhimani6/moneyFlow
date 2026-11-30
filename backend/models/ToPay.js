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
    fromName: {
      type: String,
      required: [true, "From name is required"],
      trim: true,
    },
    forName: {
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
      enum: ["Add Balance", "Expense", "Loan", "Paid", "Split", "To Pay"],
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
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

toPaySchema.virtual("forFromName").get(function () {
  return this.fromName;
}).set(function (v) {
  this.fromName = v;
});

toPaySchema.pre("save", function () {
  if (this.isModified("fromName") && this.fromName) {
    this.fromName = capitalizeName(this.fromName);
  }
  if (this.isModified("forName") && this.forName) {
    this.forName = capitalizeName(this.forName);
  }
});

module.exports = mongoose.model("ToPay", toPaySchema, "to-pay");
